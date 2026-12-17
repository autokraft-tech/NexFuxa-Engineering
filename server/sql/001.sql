CREATE TABLE models (key TEXT PRIMARY KEY, body TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE projects (id TEXT PRIMARY KEY, rev INTEGER NOT NULL);
CREATE TABLE revisions (
 project TEXT REFERENCES projects ON DELETE CASCADE, rev INTEGER, body TEXT NOT NULL,
 PRIMARY KEY(project,rev));
CREATE TABLE refs (
 project TEXT REFERENCES projects ON DELETE CASCADE, model TEXT REFERENCES models, prefix TEXT NOT NULL);
CREATE INDEX by_model ON refs(model);
CREATE INDEX by_project ON refs(project);
CREATE TABLE runs (
 id TEXT PRIMARY KEY, project TEXT, rev INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP,
 models TEXT NOT NULL, result TEXT NOT NULL, confirmed TEXT,
 FOREIGN KEY(project,rev) REFERENCES revisions ON DELETE CASCADE);
CREATE INDEX history ON runs(project,created);
