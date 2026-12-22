const { test, expect } = require("@playwright/test");

const dataSources = "/kb_ai_poc_datasource/webapp/index.html?sap-ui-xx-componentPreload=off";
const service = "**/odata/v4/kb-ai-chatbot/";
const headers = { "OData-Version": "4.0" };

test("upload, poll indexing status and delete a file", async ({ page }, testInfo) => {
    let files = [];
    await page.route(service + "readFiles()", route => route.fulfill({ headers, json: { value: [{ files }] } }));
    await page.route(service + "uploadFile", route => {
        files = [{ filename: "notes.md", status: "queued", uploaded_at: "2026-02-02T16:00:00Z" }];
        return route.fulfill({ headers, json: { value: "Uploaded" } });
    });
    await page.route(service + "deleteFile", route => {
        files = [];
        return route.fulfill({ headers, json: { value: "Deleted" } });
    });

    await page.goto(dataSources);
    await expect(page.getByRole("heading", { name: "Data Sources (0)" })).toBeVisible();
    const input = page.locator("input[type=file]");
    const file = { name: "notes.md", mimeType: "text/plain", buffer: Buffer.from("test") };
    const upload = page.getByRole("button", { name: "Upload", exact: true });
    await input.setInputFiles(file);
    const posted = page.waitForRequest(service + "uploadFile");
    await upload.click();
    expect((await posted).postDataJSON()).toEqual({ fileName: file.name, file: "dGVzdA==" });
    const row = page.getByRole("row").filter({ hasText: file.name });
    await expect(row).toContainText("Processing");
    files[0].status = "complete";
    await expect(row).toContainText("Uploaded", { timeout: 10000 });
    await page.screenshot({ path: testInfo.outputPath("uploaded.png") });

    await input.setInputFiles(file);
    await upload.click();
    await expect(page.getByText("notes.md already exists in Data Source.")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("duplicate.png") });
    await page.getByRole("button", { name: "Close", exact: true }).click();

    await row.getByRole("checkbox", { name: "Item Selection" }).click();
    const deleteFiles = page.getByRole("button", { name: "Delete Files" });
    await deleteFiles.click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(row).toBeVisible();
    await deleteFiles.click();
    const deleted = page.waitForRequest(service + "deleteFile");
    await page.getByRole("button", { name: "OK", exact: true }).click();
    expect((await deleted).postDataJSON()).toEqual({ filenames: [file.name] });
    await expect(row).toHaveCount(0);
    await expect(deleteFiles).toBeDisabled();
});

test("a destination error keeps the selected file available for retry", async ({ page }, testInfo) => {
    const files = [{ filename: "retry.txt", status: "failed" }];
    await page.route(service + "readFiles()", route => route.fulfill({ headers, json: { value: [{ files }] } }));
    await page.route(service + "deleteFile", route =>
        route.fulfill({ headers, json: { statusCode: 500, MESSAGE: "Cannot delete file" } }));
    await page.goto(dataSources);
    const row = page.getByRole("row").filter({ hasText: "retry.txt" });
    await expect(row).toContainText("Failed");
    const selection = row.getByRole("checkbox", { name: "Item Selection" });
    await selection.click();
    await page.getByRole("button", { name: "Delete Files" }).click();
    await page.getByRole("button", { name: "OK", exact: true }).click();
    await expect(page.getByText("Cannot delete file")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("delete-error.png") });
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(selection).toBeChecked();
});

test("Jira login updates the integrations card through the popup callback", async ({ page, context }) => {
    await page.route(service + "readFiles()", route => route.fulfill({ headers, json: { value: [{ files: [] }] } }));
    await page.route(service + "jiraAuthorizeUrl()", route =>
        route.fulfill({ headers, json: { value: new URL("jira-callback.html?code=test&state=test", page.url()).href } }));
    await context.route(service + "connectJira", route => route.fulfill({ headers, json: { connected: true } }));
    await page.goto(dataSources);
    const jira = page.getByRole("row").filter({ hasText: "Jira" });
    await jira.getByRole("button", { name: "Connect" }).click();
    await expect(jira).toContainText("Connected");
});

test("a new chat takes its title from the first message", async ({ page }, testInfo) => {
    await page.goto("/kb_ai_poc_chatbot/webapp/index.html?sap-ui-xx-componentPreload=off");
    const title = page.locator("[id$='--chatTitleId']");
    await expect(title).not.toBeEmpty();
    await page.getByRole("button", { name: "+ NEW CHAT" }).click();
    await expect(title).toHaveText("New Chat");
    await expect(page.getByText(/^Today, /).first()).toBeVisible();

    // Keep the new question local and exercise the retry message.
    await page.route(service + "$batch", route => route.fulfill({ status: 500, headers }));
    await page.getByPlaceholder("Ask a question about your knowledge sources").fill("How do I get started?");
    await page.locator("[id$='--chatFeedInputId'] button").click();
    await expect(title).toHaveText("How do I get started?");
    await expect(page.getByText("Couldn't get an answer from the AI. Try again.")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("chat.png") });
});
