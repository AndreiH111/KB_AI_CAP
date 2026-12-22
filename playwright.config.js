const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
    testDir: "./tests",
    outputDir: "test-screenshots/results",
    // UI5 loads from the SAP CDN before the first controls appear.
    expect: { timeout: 15000 },
    use: {
        baseURL: "http://127.0.0.1:4707",
        screenshot: "only-on-failure"
    },
    projects: ["chromium", "firefox", "webkit"].map(browserName => ({
        name: browserName,
        use: { browserName }
    })),
    webServer: {
        command: "npm run frontend -- --with-mocks --in-memory --port 4707",
        url: "http://127.0.0.1:4707/odata/v4/kb-ai-chatbot/$metadata"
    }
});
