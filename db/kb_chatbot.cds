namespace kb_chatbot;

entity ChatbotData {
    key ID: String;
    sessionId: String; // groups a chat's turns; rows saved before it existed use ID as their session
    chatbotQuestion: LargeString;
    chatbotAnswer: LargeString; // String is NVARCHAR(5000) on HANA, too short for long answers
    sources: LargeString; // the answer's citations as JSON: [{ n, locator }]
    createdAt: Timestamp @cds.on.insert: $now;
}

// One Atlassian OAuth connection per user; not exposed by any service
entity JiraConnections {
    key userId: String;
    clientId: String; // the OAuth client Atlassian issued the tokens to, needed to refresh them
    tokens: LargeString; // AES-GCM sealed JSON { access_token, refresh_token }
    expiresAt: Timestamp; // when access_token expires
}
