sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/core/IntervalTrigger",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "sap/m/library",
    "sap/base/Log",
    "../model/models"
], (Controller, IntervalTrigger, JSONModel, MessageToast, MessageBox, mobileLibrary, Log, models) => {
    "use strict";

    const STATUS_POLL_MS = 5000;

    // Backend index job status → status text and ObjectStatus state
    const STATUS = {
        queued: ["dataSource.status.processing", "Warning"],
        running: ["dataSource.status.processing", "Warning"],
        complete: ["dataSource.status.uploaded", "Success"],
        failed: ["dataSource.status.failed", "Error"]
    };

    return Controller.extend("com.takeda.kbaipoc.controller.DataSource", {
        onInit() {
            this._oService = this.getOwnerComponent().getModel();
            this.getView().setModel(new JSONModel({ files: [], count: 0 }), "files");
            this._oStatusPoll = new IntervalTrigger(0);
            this._oStatusPoll.addListener(() => {
                // IntervalTrigger also fires immediately when polling starts.
                if (!this._pFiles) {
                    this._loadFiles();
                }
            });
            this._loadFiles();

            this.getView().setModel(new JSONModel({ busy: true, jira: { connected: false } }), "integrations");
            // The Jira login popup (jira-callback.html) reports how the login ended
            this._oJiraChannel = new BroadcastChannel("jira-connect");
            this._oJiraChannel.onmessage = (oEvent) => this._onJiraLoginEnded(oEvent.data);
            this._loadJira();
        },

        async _loadJira() {
            const oModel = this.getView().getModel("integrations");
            try {
                oModel.setProperty("/jira", await models.invoke(this._oService, "/jiraConnection(...)"));
            } catch (oError) {
                Log.error("Jira status error", oError.message);
            } finally {
                oModel.setProperty("/busy", false);
            }
        },

        _onJiraLoginEnded(oResult) {
            const oBundle = this.getView().getModel("i18n").getResourceBundle();
            if (oResult.connected) {
                this.getView().getModel("integrations").setProperty("/jira/connected", true);
                MessageToast.show(oBundle.getText("integrations.jira.connectSuccess"));
            } else {
                MessageBox.error(oBundle.getText("integrations.jira.connectFailed"), { details: oResult.error });
            }
        },

        async onConnectJira() {
            const oModel = this.getView().getModel("integrations");
            const oBundle = this.getView().getModel("i18n").getResourceBundle();
            // Reserve the OAuth popup during the click. URLHelper cannot return a handle for a later redirect.
            const oPopup = open("", "jira-login", "popup,width=600,height=720");
            oModel.setProperty("/busy", true);

            try {
                const { value: sAuthorizeUrl } = await models.invoke(this._oService, "/jiraAuthorizeUrl(...)");
                if (oPopup) {
                    oPopup.location.href = sAuthorizeUrl;
                } else {
                    mobileLibrary.URLHelper.redirect(sAuthorizeUrl);
                }
            } catch (oError) {
                Log.error("Jira connection error", oError.message);
                oPopup?.close();
                MessageBox.error(oBundle.getText("integrations.jira.connectFailed"), { details: oError.message });
            } finally {
                oModel.setProperty("/busy", false);
            }
        },

        onExit() {
            this._pFiles = null;
            this._oStatusPoll.destroy();
            this._oJiraChannel.close();
        },

        async _loadFiles() {
            const pFiles = models.invoke(this._oService, "/readFiles(...)");
            this._pFiles = pFiles;
            try {
                const oData = await pFiles;
                if (this._pFiles !== pFiles) {
                    return;
                }
                const aRawFiles = oData.value?.[0]?.files || [];
                const oBundle = this.getOwnerComponent().getModel("i18n").getResourceBundle();

                const aFiles = aRawFiles.map((oFile) => {
                    const [sStatusKey, sStatusState] = STATUS[oFile.status] || STATUS.complete;

                    return {
                        fileName: oFile.filename || "",
                        // a Date, so the DateTime type shows it in the user's timezone
                        uploadedOn: oFile.uploaded_at ? new Date(oFile.uploaded_at) : null,
                        uploadedBy: oFile.uploaded_by || "anonymous@email.com",
                        statusText: oBundle.getText(sStatusKey),
                        statusState: sStatusState
                    };
                });

                this.getView().getModel("files").setProperty("/files", aFiles);

                // Re-check while files are still being indexed so their status updates without a reload
                const bIndexing = aRawFiles.some((oFile) => ["queued", "running"].includes(oFile.status));
                this._oStatusPoll.setInterval(bIndexing ? STATUS_POLL_MS : 0);
            } catch (oError) {
                Log.error("Error loading files", oError.message);
            } finally {
                if (this._pFiles === pFiles) {
                    this._pFiles = null;
                }
            }
        },

        onUpdateFinished(oEvent) {
            this.getView().getModel("files").setProperty("/count", oEvent.getParameter("actual"));
        },

        onRefreshFiles() {
            this._loadFiles();
        },

        onSelectionChange(oEvent) {
            const oTable = oEvent.getSource();
            const bHasSelection = oTable.getSelectedItems().length > 0;

            this.byId("idDeleteFilesBtn").setEnabled(bHasSelection);
        },

        onDeleteFiles() {
            const oPage = this.byId("dataSourceDynamicPageId");
            const oTable = this.byId("idDataSourceTable");
            const aFileNames = oTable.getSelectedItems().map((oItem) =>
                oItem.getBindingContext("files").getProperty("fileName")
            );
            const oBundle = this.getView().getModel("i18n").getResourceBundle();

            MessageBox.confirm(oBundle.getText("dataSource.delete.confirm"), {
                actions: [MessageBox.Action.OK, MessageBox.Action.CANCEL],
                emphasizedAction: MessageBox.Action.OK,
                onClose: async (sAction) => {
                    if (sAction !== MessageBox.Action.OK) {
                        return;
                    }

                    oPage.setBusy(true);
                    try {
                        await models.invoke(this._oService, "/deleteFile(...)", { filenames: aFileNames });
                        MessageToast.show(oBundle.getText("dataSource.delete.success"));
                        oTable.removeSelections(true);
                        this.byId("idDeleteFilesBtn").setEnabled(false);
                        await this._loadFiles();
                    } catch (oError) {
                        Log.error("Delete error", oError.message);
                        MessageBox.error(oError.message || oBundle.getText("dataSource.delete.error"));
                    } finally {
                        oPage.setBusy(false);
                    }
                }
            });
        },

        handleUploadPress() {
            const oUploader = this.byId("fileUploader");
            const oFile = oUploader.getFocusDomRef()?.files?.[0];
            const oBundle = this.getView().getModel("i18n").getResourceBundle();

            if (!oFile) {
                MessageToast.show(oBundle.getText("dataSource.upload.selectFile"));
                return;
            }

            const aExistingFiles = this.getView().getModel("files").getProperty("/files");
            if (aExistingFiles.some((oExistingFile) => oExistingFile.fileName === oFile.name)) {
                MessageBox.error(oBundle.getText("dataSource.upload.fileExists", [oFile.name]));
                return;
            }

            const oPage = this.byId("dataSourceDynamicPageId");
            const oReader = new FileReader();
            oPage.setBusy(true);
            oReader.onerror = () => {
                oPage.setBusy(false);
                MessageBox.error(oBundle.getText("dataSource.upload.error"));
            };
            oReader.onload = async () => {
                try {
                    await models.invoke(this._oService, "/uploadFile(...)", {
                        file: oReader.result.split(",")[1],
                        fileName: oFile.name
                    });
                    MessageToast.show(oBundle.getText("dataSource.upload.success"));
                    oUploader.clear();
                    await this._loadFiles();
                } catch (oError) {
                    Log.error("Upload error", oError.message);
                    MessageBox.error(oError.message || oBundle.getText("dataSource.upload.failed"));
                } finally {
                    oPage.setBusy(false);
                }
            };
            oReader.readAsDataURL(oFile);
        }
    });
});
