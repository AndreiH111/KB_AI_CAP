sap.ui.define(function () {
    "use strict";

    return {
        name: "QUnit test suite for com.takeda.kbaipoc",
        tests: {
            unit: {
                page: "ui5://test-resources/com/takeda/kbaipoc/unit/unitTests.qunit.html"
            },
            integration: {
                page: "ui5://test-resources/com/takeda/kbaipoc/integration/opaTests.qunit.html"
            }
        }
    };
});
