CREATE TABLE IF NOT EXISTS users (
  id varchar(36) PRIMARY KEY,
  email varchar(320) NOT NULL UNIQUE,
  password_hash varchar(512) NOT NULL,
  role varchar(32) NOT NULL DEFAULT 'user',
  mode varchar(16) NOT NULL DEFAULT 'client',
  is_active boolean NOT NULL DEFAULT true,
  is_email_verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_users_email ON users(email);

CREATE TABLE IF NOT EXISTS user_profiles (
  id varchar(36) PRIMARY KEY,
  user_id varchar(36) NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  full_name varchar(160) NOT NULL,
  username varchar(80) UNIQUE,
  headline varchar(160),
  bio text,
  location varchar(160),
  skills text,
  avatar_url varchar(500)
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_user_profiles_user_id ON user_profiles(user_id);

CREATE TABLE IF NOT EXISTS jobs (
  id varchar(36) PRIMARY KEY,
  client_id varchar(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title varchar(200) NOT NULL,
  description text NOT NULL,
  category varchar(100),
  skills text,
  location varchar(160),
  work_mode varchar(20) NOT NULL DEFAULT 'remote',
  job_type varchar(30) NOT NULL DEFAULT 'freelance',
  budget_minor integer,
  currency varchar(3) NOT NULL DEFAULT 'USD',
  status varchar(20) NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_jobs_category ON jobs(category);
CREATE INDEX IF NOT EXISTS ix_jobs_client_id ON jobs(client_id);
CREATE INDEX IF NOT EXISTS ix_jobs_created_at ON jobs(created_at);
CREATE INDEX IF NOT EXISTS ix_jobs_job_type ON jobs(job_type);
CREATE INDEX IF NOT EXISTS ix_jobs_location ON jobs(location);
CREATE INDEX IF NOT EXISTS ix_jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS ix_jobs_title ON jobs(title);
CREATE INDEX IF NOT EXISTS ix_jobs_work_mode ON jobs(work_mode);

CREATE TABLE IF NOT EXISTS job_applications (
  id varchar(36) PRIMARY KEY,
  job_id varchar(36) NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  expert_id varchar(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cover_note text,
  status varchar(20) NOT NULL DEFAULT 'submitted',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_job_expert_application UNIQUE(job_id, expert_id)
);
CREATE INDEX IF NOT EXISTS ix_job_applications_expert_id ON job_applications(expert_id);
CREATE INDEX IF NOT EXISTS ix_job_applications_job_id ON job_applications(job_id);
CREATE INDEX IF NOT EXISTS ix_job_applications_status ON job_applications(status);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id varchar(36) PRIMARY KEY,
  user_id varchar(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash varchar(128) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS ix_refresh_tokens_user_id ON refresh_tokens(user_id);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id varchar(36) PRIMARY KEY,
  user_id varchar(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash varchar(128) NOT NULL UNIQUE,
  purpose varchar(32) NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
CREATE INDEX IF NOT EXISTS ix_auth_tokens_expires_at ON auth_tokens(expires_at);
CREATE INDEX IF NOT EXISTS ix_auth_tokens_purpose ON auth_tokens(purpose);
CREATE UNIQUE INDEX IF NOT EXISTS ix_auth_tokens_token_hash ON auth_tokens(token_hash);
CREATE INDEX IF NOT EXISTS ix_auth_tokens_user_id ON auth_tokens(user_id);

CREATE TABLE IF NOT EXISTS user_reports (
  id varchar(36) PRIMARY KEY,
  reporter_id varchar(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type varchar(30) NOT NULL,
  target_id varchar(36) NOT NULL,
  category varchar(80) NOT NULL,
  description text,
  status varchar(20) NOT NULL DEFAULT 'submitted',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_user_reports_reporter_id ON user_reports(reporter_id);
CREATE INDEX IF NOT EXISTS ix_user_reports_target_id ON user_reports(target_id);

CREATE TABLE IF NOT EXISTS projects (
  id varchar(36) PRIMARY KEY,
  application_id varchar(36) NOT NULL REFERENCES job_applications(id) ON DELETE RESTRICT,
  job_id varchar(36) NOT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
  client_id varchar(36) NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  expert_id varchar(36) NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title varchar(200) NOT NULL,
  description text,
  status varchar(24) NOT NULL DEFAULT 'active',
  progress_percent integer NOT NULL DEFAULT 0,
  due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_project_application UNIQUE(application_id)
);
CREATE INDEX IF NOT EXISTS ix_projects_application_id ON projects(application_id);
CREATE INDEX IF NOT EXISTS ix_projects_client_id ON projects(client_id);
CREATE INDEX IF NOT EXISTS ix_projects_expert_id ON projects(expert_id);
CREATE INDEX IF NOT EXISTS ix_projects_job_id ON projects(job_id);
CREATE INDEX IF NOT EXISTS ix_projects_status ON projects(status);

CREATE TABLE IF NOT EXISTS project_milestones (
  id varchar(36) PRIMARY KEY,
  project_id varchar(36) NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title varchar(200) NOT NULL,
  description text,
  due_at timestamptz,
  status varchar(20) NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS ix_project_milestones_project_id ON project_milestones(project_id);
CREATE INDEX IF NOT EXISTS ix_project_milestones_status ON project_milestones(status);

CREATE TABLE IF NOT EXISTS project_activities (
  id varchar(36) PRIMARY KEY,
  project_id varchar(36) NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  actor_id varchar(36) NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  event_type varchar(40) NOT NULL,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_project_activities_actor_id ON project_activities(actor_id);
CREATE INDEX IF NOT EXISTS ix_project_activities_created_at ON project_activities(created_at);
CREATE INDEX IF NOT EXISTS ix_project_activities_event_type ON project_activities(event_type);
CREATE INDEX IF NOT EXISTS ix_project_activities_project_id ON project_activities(project_id);

CREATE TABLE IF NOT EXISTS conversations (
  id varchar(36) PRIMARY KEY,
  project_id varchar(36) REFERENCES projects(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_conversations_project_id ON conversations(project_id);
CREATE INDEX IF NOT EXISTS ix_conversations_updated_at ON conversations(updated_at);

CREATE TABLE IF NOT EXISTS conversation_participants (
  id varchar(36) PRIMARY KEY,
  conversation_id varchar(36) NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id varchar(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at timestamptz,
  joined_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_conversation_participant UNIQUE(conversation_id, user_id)
);
CREATE INDEX IF NOT EXISTS ix_conversation_participants_conversation_id ON conversation_participants(conversation_id);
CREATE INDEX IF NOT EXISTS ix_conversation_participants_user_id ON conversation_participants(user_id);

CREATE TABLE IF NOT EXISTS messages (
  id varchar(36) PRIMARY KEY,
  conversation_id varchar(36) NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id varchar(36) NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body text,
  message_type varchar(20) NOT NULL DEFAULT 'text',
  attachment_url varchar(1000),
  voice_note_url varchar(1000),
  client_message_id varchar(100),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_messages_client_message_id ON messages(client_message_id);
CREATE INDEX IF NOT EXISTS ix_messages_conversation_id ON messages(conversation_id);
CREATE INDEX IF NOT EXISTS ix_messages_created_at ON messages(created_at);
CREATE INDEX IF NOT EXISTS ix_messages_sender_id ON messages(sender_id);
