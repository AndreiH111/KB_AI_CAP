const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
    testDir: "./tests",
    outputDir: "test-screenshots/results",
    use: {
        baseURL: "http://127.0.0.1:4707",
        screenshot: "only-on-failure"
    },
    projects: ["chromium", "firefox", "webkit"].map(browserName => ({
        name: browserName,
        use: { browserName }
    })),
    webServer: {
        command: "npx cds serve all --with-mocks --in-memory --port 4707",
        url: "http://127.0.0.1:4707/odata/v4/kb-ai-chatbot/$metadata"
    }
});
