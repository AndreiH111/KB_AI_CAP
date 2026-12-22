# Getting Started

## Run locally

1. In `edge-kb-ai`, run `npm run backend`. If that checkout lacks the npm script, activate its Python environment and run `python -m uvicorn main:app`.
2. In a second terminal, open this repository. Run `npm ci` once to install dependencies, then run `npm run frontend`.

Open the [chatbot](http://localhost:4004/kb_ai_poc_chatbot/webapp/index.html) or [Data Sources](http://localhost:4004/kb_ai_poc_datasource/webapp/index.html). CAP forwards requests to the local Python API on port 8000. It uses `db.sqlite` when present and an in-memory database otherwise.

## User acceptance testing

Download the [UAT workbook](docs/uat/KB_AI_User_Acceptance_Tests.xlsx) and extract the [sample files](docs/uat/KB_AI_Test_Files.zip). Start with the **Test Setup** sheet. Run the 42 scenarios in ID order in a test environment, recording each result in **Pass QC**.

## Project layout

File or Folder | Purpose
---------|----------
`app/` | content for UI frontends goes here
`db/` | your domain models and data go here
`srv/` | your service models and code go here
`readme.md` | this getting started guide

## Next Steps

- Open a new terminal and run `cds watch`
- (in VS Code simply choose _**Terminal** > Run Task > cds watch_)
- Start with your domain model, in a CDS file in `db/`

## Learn More

Learn more at <https://cap.cloud.sap>.
