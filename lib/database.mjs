import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

export function database(directory) {
  mkdirSync(directory,{recursive:true,mode:0o700});
  const db=new DatabaseSync(resolve(directory,'onboarding.sqlite'));
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  // Versioned startup migration. No schema mutations occur in request handlers.
  const version=Number(db.prepare('PRAGMA user_version').get().user_version);
  if(version<1) db.exec(
    "BEGIN;"+
    "CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, company TEXT NOT NULL, email TEXT NOT NULL, project TEXT NOT NULL, sector TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', dueDate TEXT NOT NULL, createdAt TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', summary TEXT NOT NULL, planSource TEXT NOT NULL, portalToken TEXT NOT NULL UNIQUE, kickoffAt TEXT, kickoffRequested TEXT, portalNote TEXT NOT NULL DEFAULT '', isDemo INTEGER NOT NULL DEFAULT 0);"+
    "CREATE TABLE tasks (id TEXT PRIMARY KEY, clientId TEXT NOT NULL REFERENCES clients(id), title TEXT NOT NULL, description TEXT NOT NULL, type TEXT NOT NULL CHECK(type IN ('file','confirmation')), status TEXT NOT NULL DEFAULT 'missing' CHECK(status IN ('missing','uploaded','approved')), position INTEGER NOT NULL);"+
    "CREATE INDEX tasks_client ON tasks(clientId);"+
    "CREATE TABLE documents (id TEXT PRIMARY KEY, clientId TEXT NOT NULL REFERENCES clients(id), taskId TEXT NOT NULL REFERENCES tasks(id), name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, createdAt TEXT NOT NULL);"+
    "CREATE TABLE messages (id TEXT PRIMARY KEY, clientId TEXT NOT NULL REFERENCES clients(id), kind TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'draft', createdAt TEXT NOT NULL, sentAt TEXT, providerId TEXT, error TEXT, dedupeKey TEXT NOT NULL UNIQUE);"+
    "CREATE INDEX messages_client ON messages(clientId);"+
    "CREATE TABLE activities (id TEXT PRIMARY KEY, clientId TEXT REFERENCES clients(id), title TEXT NOT NULL, createdAt TEXT NOT NULL);"+
    "CREATE TABLE sessions (tokenHash TEXT PRIMARY KEY, expiresAt INTEGER NOT NULL);"+
    "PRAGMA user_version=1; COMMIT;"
  );
  if(version<2) db.exec("BEGIN; ALTER TABLE messages ADD COLUMN taskSnapshot TEXT NOT NULL DEFAULT ''; PRAGMA user_version=2; COMMIT;");
  return db;
}
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const value=fn(); db.exec('COMMIT'); return value; }
  catch(error) { db.exec('ROLLBACK'); throw error; }
}
