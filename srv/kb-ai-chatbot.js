const cds = require('@sap/cds');

const { executePOSTDestination, executeGETDestination, executeDELETEDestination } = require('./handlers/dest.js');
const jira = require('./handlers/jira.js');
const mLogs = cds.log('logger');
const { SUCCESS, INFO, ERROR, STATUS_CODE } = require('./constants/index');
const { INSERT, DELETE } = require('@sap/cds/lib/ql/cds-ql.js');
class ChatbotService extends cds.ApplicationService {
    init() {

        const { ChatbotData } = this.entities;

        this.on('askChatbot', async (req) => {
            const reqAction = '/ai/chat';
            const { question: userQuestion, sessionId, fileName } = req.data;

            try {
                mLogs.info(INFO.SEND_REQUEST);

                // Send this chat's earlier turns so the API keeps context even after it restarts.
                // Rows saved before sessionId existed are one-turn chats keyed by their ID.
                const history = sessionId ? await SELECT.from(ChatbotData)
                    .columns('chatbotQuestion as question', 'chatbotAnswer as answer')
                    .where`sessionId = ${sessionId} or ID = ${sessionId}`
                    .orderBy('createdAt') : [];

                const payload = {
                    question: userQuestion,
                    session_id: sessionId,
                    history
                };

                // The API rejects an empty filename; leaving it out searches all files.
                if (fileName) {
                    payload.filename = fileName;
                }

                // Jira tools act as the user once they connected Jira; the chat still answers without it
                const jiraCredentials = await jira.credentials(req.user.id).catch((error) => {
                    mLogs.warn('Jira credentials unavailable:', error.message);
                    return null;
                });
                if (jiraCredentials) {
                    payload.jira = jiraCredentials;
                }

                const res = await executePOSTDestination(reqAction, payload);
                // Older API versions send no sources and may send tools_used: null.
                const sources = res.sources || [];

                await INSERT.into(ChatbotData).entries({
                    ID: cds.utils.uuid(),
                    sessionId: res.session_id,
                    chatbotQuestion: userQuestion,
                    chatbotAnswer: res.answer,
                    sources: JSON.stringify(sources)
                });

                mLogs.info(SUCCESS.REQUEST_RECEIVED);
                return { answer: res.answer, sources, toolsUsed: res.tools_used || [] };

            } catch (error) {
                mLogs.error(ERROR.REQUEST_ERROR, error);
                return req.reject(STATUS_CODE.SERVER_ERROR, ERROR.REQUEST_ERROR);
            }
        });

        this.on('READ', ChatbotData, async () => {
            try {
                const data = await SELECT.from(ChatbotData).orderBy('createdAt');
                return data;
            } catch (error) {
                mLogs.error(ERROR.READ_ERROR, error);
                return {
                    statusCode: STATUS_CODE.SERVER_ERROR,
                    MESSAGE: ERROR.READ_ERROR
                };
            }
        });

        this.on('uploadFile', async (req) => {
            const reqAction = '/ai/upload';
            const uploadedFile = req.data.file;
            const fileName = req.data.fileName;

            try {
                mLogs.info(INFO.UPLOADING_FILE);

                const buffer = Buffer.from(uploadedFile, 'base64');
                const payload = new FormData();
                payload.append(
                    'file',
                    new Blob([buffer]),
                    fileName
                );
                payload.append('uploaded_by', req.user.attr?.email || '');

                const res = await executePOSTDestination(reqAction, payload);
                
                mLogs.info(SUCCESS.REQUEST_RECEIVED);

                mLogs.info(SUCCESS.INSERT_SUCCESS);

                return SUCCESS.INSERT_SUCCESS;

            } catch (error) {
                mLogs.error(ERROR.REQUEST_ERROR, error);

                return {
                    statusCode: STATUS_CODE.SERVER_ERROR,
                    message: ERROR.REQUEST_ERROR
                }
            }
        });

        this.on('readFiles', async () => {
            const reqAction = '/ai/files';

            try {
                // Index jobs (newest first, kept in memory until the API restarts) tell whether a file is still processing
                const [res, jobs] = await Promise.all([
                    executeGETDestination(reqAction),
                    executeGETDestination('/ai/jobs').then((data) => data.jobs, () => []) // the file list must not depend on jobs
                ]);
                const latestStatus = {};
                for (const job of jobs) if (job.filename) latestStatus[job.filename] ??= job.status;
                for (const file of res.files) file.status = latestStatus[file.filename] ?? 'complete';

                return res;
            } catch (error) {
                mLogs.error(ERROR.READ_ERROR, error);
                return {
                    statusCode: STATUS_CODE.SERVER_ERROR,
                    MESSAGE: ERROR.READ_ERROR
                };
            }
        });

        this.on('deleteFile', async (req) => {
            const deletedFiles = req.data.filenames;
            const reqAction = `/ai/files`; 

            try { 
                mLogs.info(INFO.DELETING_FILE);
                
                const payload = {
                    filenames: deletedFiles
                };

                const res = await executeDELETEDestination(reqAction, payload);

                mLogs.info(SUCCESS.DELETE_SUCCESS);

                return SUCCESS.DELETE_SUCCESS;
            } catch (error) {
                mLogs.error(ERROR.REQUEST_ERROR, error);
                return {
                    statusCode: STATUS_CODE.SERVER_ERROR,
                    MESSAGE: ERROR.REQUEST_ERROR
                };
            }
        });

        this.on('jiraConnection', (req) => jira.status(req.user.id));

        this.on(['jiraAuthorizeUrl', 'connectJira'], async (req) => {
            try {
                return await (req.event === 'jiraAuthorizeUrl'
                    ? jira.authorizeUrl(req.user.id)
                    : jira.connect(req.user.id, req.data.code, req.data.state));
            } catch (error) {
                mLogs.error(`${req.event} failed:`, error.message);
                return req.reject(error.status ?? STATUS_CODE.SERVER_ERROR, error.message);
            }
        });

        return super.init();
    }
}

module.exports = { ChatbotService };