sap.ui.define([
    "sap/ui/model/json/JSONModel",
    "sap/ui/Device"
],
function (JSONModel, Device) {
    "use strict";

    const HTTP_ERROR = 400;

    return {
        async invoke(oModel, sPath, mParameters = {}) {
            const oBinding = oModel.bindContext(sPath);
            try {
                for (const [sName, vValue] of Object.entries(mParameters)) {
                    oBinding.setParameter(sName, vValue);
                }
                await oBinding.invoke("$direct");
                const oResult = oBinding.getBoundContext().getObject();
                // CAP can report a destination failure inside an otherwise successful OData response.
                const oData = Array.isArray(oResult.value) ? oResult.value[0] : oResult;
                if (oData?.statusCode >= HTTP_ERROR) {
                    throw new Error(oData.detail || oData.message || oData.MESSAGE || oData.data?.detail || oData.error?.message);
                }
                return oResult;
            } finally {
                oBinding.destroy();
            }
        },

        /**
         * Provides runtime information for the device the UI5 app is running on as a JSONModel.
         * @returns {sap.ui.model.json.JSONModel} The device model.
         */
        createDeviceModel: function () {
            var oModel = new JSONModel(Device);
            oModel.setDefaultBindingMode("OneWay");
            return oModel;
        }
    };

});
