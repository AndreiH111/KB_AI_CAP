const { existsSync } = require("node:fs");
const cds = require("@sap/cds");

process.env.destinations = JSON.stringify([{
    name: "KB_AI_POC",
    url: "http://127.0.0.1:8000",
    authentication: "NoAuthentication"
}]);

// CAP's mock authentication and the local API are for this machine only.
cds.once("bootstrap", app => {
    const listen = app.listen.bind(app);
    app.listen = port => listen(port, "127.0.0.1");
});

const args = process.argv.slice(2);
if (!existsSync("db.sqlite")) args.push("--in-memory");
cds.exec("all", ...args);
