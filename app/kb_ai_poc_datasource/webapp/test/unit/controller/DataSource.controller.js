/*global QUnit*/

sap.ui.define([
	"sap/ui/base/ManagedObject",
	"com/takeda/kbaipoc/model/models",
	"com/takeda/kbaipoc/controller/DataSource.controller"
], function (ManagedObject, models, Controller) {
	"use strict";

	QUnit.module("DataSource Controller");

	QUnit.test("Initializes empty files and a pending Jira connection check", function (assert) {
		const oController = new Controller();
		const oView = new ManagedObject();
		oController.getView = () => oView;
		oController.getOwnerComponent = () => oView;
		this.stub(models, "invoke").returns(Promise.resolve({ connected: false }));

		oController.onInit();
		assert.deepEqual(oView.getModel("files").getData(), { files: [], count: 0 });
		assert.ok(oView.getModel("integrations").getProperty("/busy"));
		oController.onExit();
		oController.destroy();
		oView.destroy();
	});

});
