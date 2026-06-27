#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::{DateTime, Utc};
use notify::{recommended_watcher, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use rand::RngCore;
use regex::Regex;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File},
    io::{Read, Write},
    net::TcpListener,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant, SystemTime},
};
use tauri::{Manager, State};
use walkdir::WalkDir;
use zip::ZipArchive;

const GRAPH_TENANT_ID: &str = "Lenztx.onmicrosoft.com";
const GRAPH_CLIENT_ID: &str = "c5d64e4b-6ba4-4485-89de-bbf9cda43eb8";
const GRAPH_SCOPES: &str = "offline_access User.Read Mail.ReadWrite Mail.Send";
const GRAPH_TOKEN_SETTING: &str = "graph_mail_token";
const GRAPH_AUTH_ERROR_SETTING: &str = "graph_mail_auth_error";
// Keep the original setting keys so existing local dashboard installs retain
// their saved email AI key/model after the provider switch to Anthropic.
const EMAIL_AI_API_KEY_SETTING: &str = "openai_api_key";
const EMAIL_AI_MODEL_SETTING: &str = "openai_email_model";
const DEFAULT_CLAUDE_EMAIL_MODEL: &str = "claude-sonnet-4-6";
const ANTHROPIC_VERSION: &str = "2023-06-01";

struct AppState {
    db_path: PathBuf,
    watchers: Mutex<HashMap<String, RecommendedWatcher>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FileTag {
    tag: String,
    tag_type: String,
    confidence: f64,
    confirmed_by_user: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FileDepartmentSuggestion {
    department_code: String,
    relationship_type: String,
    confidence: f64,
    confirmed_by_user: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FileRecord {
    id: i64,
    original_name: String,
    current_name: String,
    original_path: String,
    current_path: String,
    extension: String,
    file_type: String,
    size: i64,
    created_at: String,
    modified_at: String,
    indexed_at: String,
    content_hash: Option<String>,
    status: String,
    detected_department: Option<String>,
    department_confidence: Option<f64>,
    tags: Vec<FileTag>,
    department_suggestions: Vec<FileDepartmentSuggestion>,
    suggested_rename: Option<String>,
    suggested_next_version: Option<String>,
    needs_rename_review: bool,
    needs_version_review: bool,
    is_cross_functional: bool,
    is_ai_tagged: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Department {
    id: i64,
    name: String,
    code: String,
    description: String,
    file_count: i64,
    ai_tagged_count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AgentTool {
    name: String,
    description: String,
    input_schema: serde_json::Value,
    output_schema: serde_json::Value,
    permissions_required: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AgentDefinition {
    id: String,
    name: String,
    #[serde(rename = "type")]
    agent_type: String,
    description: String,
    supported_intents: Vec<String>,
    available_tools: Vec<AgentTool>,
    permissions: Vec<String>,
    status: String,
    last_active_at: Option<String>,
    roadmap: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AgentOrgNode {
    id: String,
    name: String,
    status: String,
    description: String,
    capabilities: Vec<String>,
    children: Option<Vec<AgentOrgNode>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ActivityLogEntry {
    id: i64,
    timestamp: String,
    requesting_agent: String,
    acting_agent: String,
    user_command: Option<String>,
    parsed_intent: Option<String>,
    action_type: String,
    target_type: Option<String>,
    target_id: Option<String>,
    previous_value: Option<String>,
    proposed_value: Option<String>,
    confirmation_status: String,
    result: Option<String>,
    error: Option<String>,
    department: Option<String>,
    file_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ConfirmationRequest {
    action_log_id: i64,
    prompt: String,
    current_filename: Option<String>,
    proposed_filename: Option<String>,
    current_path: Option<String>,
    proposed_path: Option<String>,
    current_department: Option<String>,
    proposed_department: Option<String>,
    reason: String,
    confidence: f64,
    impacted_related_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SearchResult {
    files: Vec<FileRecord>,
    total: usize,
    query: String,
    explanation: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SuggestedAction {
    id: String,
    title: String,
    description: String,
    action_type: String,
    confidence: f64,
    file_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DashboardCounts {
    total_files: i64,
    ai_tagged_files: i64,
    cross_functional_files: i64,
    rename_review_files: i64,
    version_review_files: i64,
    duplicate_candidates: i64,
    pending_confirmations: i64,
    old_file_review_files: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SafetySettings {
    safety_mode: String,
    read_only_indexing: bool,
    require_confirmation_for_all_mutations: bool,
    backup_before_mutation: bool,
    backup_folder: Option<String>,
    bulk_actions_dry_run_only: bool,
    delete_disabled: bool,
    archive_instead_of_delete: bool,
    max_file_size_mb: i64,
    old_file_review_days: i64,
    allowed_extensions: Vec<String>,
    excluded_path_fragments: Vec<String>,
    naming_standard_enforced: bool,
    versioning_standard_enforced: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StandardFileDraft {
    folder_path: Option<String>,
    date: String,
    department: String,
    workstream: String,
    project: String,
    document_type: String,
    version: String,
    status: String,
    extension: String,
    template_kind: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DashboardState {
    status: String,
    last_updated: String,
    counts: DashboardCounts,
    recent_files: Vec<FileRecord>,
    active_searches: Vec<SearchResult>,
    suggested_actions: Vec<SuggestedAction>,
    rename_review_files: Vec<FileRecord>,
    version_review_files: Vec<FileRecord>,
    cross_functional_files: Vec<FileRecord>,
    ai_tagged_files: Vec<FileRecord>,
    agents: Vec<AgentDefinition>,
    org_chart: AgentOrgNode,
    activity: Vec<ActivityLogEntry>,
    departments: Vec<Department>,
    watched_folders: Vec<String>,
    safety_settings: SafetySettings,
    email_agent: EmailAgentState,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EmailAgentState {
    mode: String,
    status: String,
    connector_status: String,
    connector_profile: Option<EmailConnectorProfile>,
    outlook_url: String,
    drafts: Vec<EmailDraft>,
    summaries: Vec<EmailSummary>,
    folders: Vec<EmailFolder>,
    selected_folder_id: Option<String>,
    inbox: Vec<EmailMailboxMessage>,
    total_mailbox_messages: Option<i64>,
    synced_mailbox_messages: Option<i64>,
    can_load_more_mailbox: Option<bool>,
    sync_source: Option<String>,
    last_sync_error: Option<String>,
    selected_message_id: Option<String>,
    mailbox_search_query: String,
    mailbox_search_results: Vec<EmailMailboxMessage>,
    tasks: Vec<EmailTaskItem>,
    search_query: String,
    search_results: Vec<EmailSummary>,
    last_action: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EmailDraft {
    id: String,
    kind: String,
    source_message_id: Option<String>,
    to: String,
    subject: String,
    body: String,
    status: String,
    requires_confirmation: bool,
    confirmed_by_user: bool,
    created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EmailSummary {
    id: String,
    message_id: Option<String>,
    subject: String,
    participants: Vec<String>,
    summary: String,
    source: String,
    received_at: Option<String>,
    web_link: Option<String>,
    created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EmailConnectorProfile {
    display_name: String,
    email: String,
    last_verified_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EmailFolder {
    id: String,
    name: String,
    path: String,
    total_count: i64,
    unread_count: i64,
    kind: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EmailAttachment {
    id: String,
    name: String,
    size: i64,
    content_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EmailMailboxMessage {
    id: String,
    subject: String,
    from: String,
    from_email: String,
    to: Vec<String>,
    preview: String,
    received_at: String,
    is_read: bool,
    has_attachments: bool,
    categories: Vec<String>,
    importance: Option<String>,
    body: Option<String>,
    attachments: Option<Vec<EmailAttachment>>,
    folder_id: Option<String>,
    web_link: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OutlookMailboxSyncResult {
    profile: EmailConnectorProfile,
    folders: Vec<EmailFolder>,
    folder_id: Option<String>,
    folder_name: Option<String>,
    messages: Vec<EmailMailboxMessage>,
    total_count: i64,
    offset: i64,
    limit: i64,
    source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OutlookDraftResult {
    draft_id: Option<String>,
    subject: String,
    result: String,
    web_link: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClaudeHubResult {
    mode: String,
    text: String,
    model: String,
    source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OutlookMessageDetailsResult {
    message: EmailMailboxMessage,
    attachments: Vec<EmailAttachment>,
    body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OutlookMessageActionRequest {
    message_id: String,
    action: String,
    target_folder_id: Option<String>,
    category: Option<String>,
    confirmed: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OutlookMessageActionResult {
    message_id: String,
    action: String,
    result: String,
    removed_from_current_view: Option<bool>,
    is_read: Option<bool>,
    categories: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GraphConnectionStatus {
    configured: bool,
    authenticated: bool,
    tenant_id: String,
    client_id: String,
    scopes: Vec<String>,
    profile: Option<EmailConnectorProfile>,
    last_error: Option<String>,
    label: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GraphAuthStartResult {
    auth_url: String,
    redirect_uri: String,
    state: String,
    message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AppRuntimeInfo {
    app_name: String,
    app_version: String,
    executable_path: String,
    database_path: String,
    data_dir: String,
    runtime: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenAiConnectionStatus {
    configured: bool,
    ready: bool,
    model: String,
    source: String,
    label: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EmailAiResult {
    action: String,
    message_id: String,
    text: String,
    model: String,
    source: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EmailComposeResult {
    to: String,
    subject: String,
    body: String,
    model: String,
    source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphTokenCache {
    access_token: String,
    refresh_token: Option<String>,
    expires_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EmailTaskItem {
    id: String,
    message_id: String,
    task: String,
    owner: String,
    due: String,
    priority: String,
    status: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FilePreview {
    file: FileRecord,
    preview_kind: String,
    preview_text: Option<String>,
    metadata: serde_json::Value,
    extraction_status: String,
    extraction_error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MasterAgentResponse {
    message: String,
    parsed_intent: Option<String>,
    routed_agent_id: Option<String>,
    files: Option<Vec<FileRecord>>,
    search_result: Option<SearchResult>,
    agents: Option<Vec<AgentDefinition>>,
    org_chart: Option<AgentOrgNode>,
    confirmation: Option<ConfirmationRequest>,
    activity: Option<Vec<ActivityLogEntry>>,
}

#[derive(Debug, Clone)]
struct Classification {
    primary_department: Option<String>,
    confidence: f64,
    secondary_departments: Vec<String>,
    tags: Vec<FileTag>,
    #[allow(dead_code)]
    is_cross_functional: bool,
    is_ai_tagged: bool,
}

#[derive(Debug, Clone)]
struct ExtractionResult {
    text: Option<String>,
    status: String,
    error: Option<String>,
}

#[derive(Debug, Clone)]
struct FileBase {
    id: i64,
    original_name: String,
    current_name: String,
    original_path: String,
    current_path: String,
    extension: String,
    file_type: String,
    size: i64,
    created_at: String,
    modified_at: String,
    indexed_at: String,
    content_hash: Option<String>,
    status: String,
}

const DEPARTMENTS: &[(&str, &str, &str)] = &[
    (
        "US Medical Affairs",
        "USMedicalAffairs",
        "US medical affairs, MSL enablement, training, launch, and VIZZ work.",
    ),
    (
        "US Pharmacovigilance",
        "USPV",
        "US pharmacovigilance, adverse event intake, safety processes, and compliance.",
    ),
    (
        "Global Pharmacovigilance",
        "GlobalPV",
        "Global PV operations, expansion, safety governance, and worldwide process work.",
    ),
    (
        "AI",
        "AI",
        "Standalone AI strategy, agent architecture, automation, and cross-functional AI work.",
    ),
];

#[tauri::command]
fn initialize_app(state: State<AppState>) -> Result<DashboardState, String> {
    ensure_database(&state.db_path)?;
    start_saved_watchers(&state)?;
    get_dashboard_state(state)
}

#[tauri::command]
fn get_dashboard_state(state: State<AppState>) -> Result<DashboardState, String> {
    let conn = connection(&state.db_path)?;
    let safety_settings = get_safety_settings(&conn)?;
    let all_files = load_files(&conn, None)?;
    let recent_files = load_files(&conn, Some(30))?;
    let rename_review_files: Vec<FileRecord> = all_files
        .iter()
        .filter(|file| file.needs_rename_review)
        .take(15)
        .cloned()
        .collect();
    let version_review_files: Vec<FileRecord> = all_files
        .iter()
        .filter(|file| file.needs_version_review)
        .take(15)
        .cloned()
        .collect();
    let cross_functional_files: Vec<FileRecord> = all_files
        .iter()
        .filter(|file| file.is_cross_functional)
        .take(15)
        .cloned()
        .collect();
    let ai_tagged_files: Vec<FileRecord> = all_files
        .iter()
        .filter(|file| file.is_ai_tagged)
        .take(15)
        .cloned()
        .collect();
    let duplicate_candidates = duplicate_candidate_count(&all_files);
    let pending_confirmations: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM action_log WHERE confirmation_status = 'pending'",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0);
    let old_file_review_files = all_files
        .iter()
        .filter(|file| is_old_file_candidate(file, &safety_settings))
        .count() as i64;

    Ok(DashboardState {
        status: if watched_folders(&conn)?.is_empty() {
            "ready".to_string()
        } else {
            "watching".to_string()
        },
        last_updated: Utc::now().to_rfc3339(),
        counts: DashboardCounts {
            total_files: all_files.len() as i64,
            ai_tagged_files: all_files.iter().filter(|file| file.is_ai_tagged).count() as i64,
            cross_functional_files: all_files
                .iter()
                .filter(|file| file.is_cross_functional)
                .count() as i64,
            rename_review_files: all_files
                .iter()
                .filter(|file| file.needs_rename_review)
                .count() as i64,
            version_review_files: all_files
                .iter()
                .filter(|file| file.needs_version_review)
                .count() as i64,
            duplicate_candidates,
            pending_confirmations,
            old_file_review_files,
        },
        recent_files,
        active_searches: Vec::new(),
        suggested_actions: suggested_actions(&all_files, &safety_settings),
        rename_review_files,
        version_review_files,
        cross_functional_files,
        ai_tagged_files,
        agents: agent_definitions(),
        org_chart: build_org_chart(),
        activity: load_activity(&conn, Some(60))?,
        departments: load_departments(&conn)?,
        watched_folders: watched_folders(&conn)?,
        safety_settings,
        email_agent: initial_email_agent_state(),
    })
}

#[tauri::command]
fn index_folder(path: String, state: State<AppState>) -> Result<DashboardState, String> {
    let folder = PathBuf::from(&path);
    if !folder.is_dir() {
        return Err("Selected path is not a folder.".to_string());
    }

    let count = index_folder_path(&state.db_path, &folder)?;
    start_watcher(&state, &path)?;
    let conn = connection(&state.db_path)?;
    log_action(
        &conn,
        "Master Agent",
        "File Finder and Organizer Agent",
        Some("index_folder"),
        Some("index_folder"),
        "index_folder",
        Some("folder"),
        Some(&path),
        None,
        None,
        "not_required",
        Some(&format!("Indexed {count} file(s) and started watcher.")),
        None,
    )?;
    drop(conn);
    get_dashboard_state(state)
}

#[tauri::command(rename_all = "camelCase")]
fn update_safety_settings(
    settings: SafetySettings,
    state: State<AppState>,
) -> Result<DashboardState, String> {
    let conn = connection(&state.db_path)?;
    save_safety_settings(&conn, &settings)?;
    log_action(
        &conn,
        "User",
        "Master Agent",
        Some("update_safety_settings"),
        Some("update_safety_settings"),
        "update_safety_settings",
        Some("settings"),
        Some("safety_settings"),
        None,
        Some(&serde_json::to_string(&settings).map_err(to_string_error)?),
        "not_required",
        Some("Updated local safety, backup, cleanup, and nomenclature policy."),
        None,
    )?;
    drop(conn);
    get_dashboard_state(state)
}

#[tauri::command]
fn search_files(query: String, state: State<AppState>) -> Result<SearchResult, String> {
    let conn = connection(&state.db_path)?;
    let files = load_files(&conn, None)?;
    let filtered = filter_files_for_query(&conn, files, &query)?;
    Ok(SearchResult {
        total: filtered.len(),
        files: filtered,
        query: query.clone(),
        explanation: format!("Matched files with local SQLite metadata, tags, filenames, and extracted text for: {query}"),
    })
}

#[tauri::command(rename_all = "camelCase")]
fn preview_file(file_id: i64, state: State<AppState>) -> Result<FilePreview, String> {
    let conn = connection(&state.db_path)?;
    let file = get_file(&conn, file_id)?;
    let metadata_row = conn
        .query_row(
            "SELECT extracted_title, extracted_author, extracted_text, extraction_status, extraction_error FROM file_metadata WHERE file_id = ?1",
            params![file_id],
            |row| {
                Ok((
                    row.get::<_, Option<String>>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, Option<String>>(4)?,
                ))
            },
        )
        .optional()
        .map_err(to_string_error)?;

    let (title, author, text, extraction_status, extraction_error) =
        metadata_row.unwrap_or((None, None, None, "metadata_only".to_string(), None));

    let preview_kind = match file.extension.as_str() {
        ".txt" => "text",
        ".md" => "markdown",
        ".csv" => "csv",
        ".docx" | ".pptx" | ".xlsx" => "office-text",
        ".pdf" => "pdf-metadata",
        ".png" | ".jpg" | ".jpeg" | ".gif" | ".webp" => "image-metadata",
        _ => "metadata",
    }
    .to_string();

    Ok(FilePreview {
        metadata: json!({
            "title": title,
            "author": author,
            "path": file.current_path,
            "size": file.size,
            "modifiedAt": file.modified_at,
            "department": file.detected_department,
            "tags": file.tags.iter().map(|tag| tag.tag.clone()).collect::<Vec<_>>()
        }),
        preview_text: text.map(|value| truncate(&value, 7000)),
        extraction_status,
        extraction_error,
        preview_kind,
        file,
    })
}

#[tauri::command(rename_all = "camelCase")]
fn open_indexed_file(file_id: i64, state: State<AppState>) -> Result<LaunchResult, String> {
    let conn = connection(&state.db_path)?;
    let file = get_file(&conn, file_id)?;
    let path = PathBuf::from(&file.current_path);
    if !path.is_file() {
        conn.execute(
            "UPDATE files SET status = 'missing', indexed_at = ?2 WHERE id = ?1",
            params![file_id, now()],
        )
        .map_err(to_string_error)?;
        return Err("The indexed file is no longer at that path. It was marked missing; re-index the folder to refresh file management.".to_string());
    }

    Command::new("cmd")
        .arg("/C")
        .arg("start")
        .arg("")
        .arg(&file.current_path)
        .spawn()
        .map_err(|error| format!("Could not open file: {error}"))?;

    log_action(
        &conn,
        "User",
        "File Finder and Organizer Agent",
        Some("open indexed file"),
        Some("open_indexed_file"),
        "open_file",
        Some("file"),
        Some(&file_id.to_string()),
        None,
        Some(&file.current_path),
        "not_required",
        Some(&format!("Opened {}.", file.current_name)),
        None,
    )?;

    Ok(LaunchResult {
        ok: true,
        kind: "file".to_string(),
        label: file.current_name.clone(),
        target: file.current_path.clone(),
        message: format!("Opened {}.", file.current_name),
    })
}

#[tauri::command(rename_all = "camelCase")]
fn reveal_indexed_file(file_id: i64, state: State<AppState>) -> Result<LaunchResult, String> {
    let conn = connection(&state.db_path)?;
    let file = get_file(&conn, file_id)?;
    let path = PathBuf::from(&file.current_path);
    if !path.exists() {
        conn.execute(
            "UPDATE files SET status = 'missing', indexed_at = ?2 WHERE id = ?1",
            params![file_id, now()],
        )
        .map_err(to_string_error)?;
        return Err("The indexed file is no longer at that path. It was marked missing; re-index the folder to refresh file management.".to_string());
    }

    Command::new("explorer.exe")
        .arg(format!("/select,{}", file.current_path))
        .spawn()
        .map_err(|error| format!("Could not show file in Explorer: {error}"))?;

    log_action(
        &conn,
        "User",
        "File Finder and Organizer Agent",
        Some("show indexed file in folder"),
        Some("reveal_indexed_file"),
        "reveal_file",
        Some("file"),
        Some(&file_id.to_string()),
        None,
        Some(&file.current_path),
        "not_required",
        Some(&format!("Showed {} in Explorer.", file.current_name)),
        None,
    )?;

    Ok(LaunchResult {
        ok: true,
        kind: "file".to_string(),
        label: file.current_name.clone(),
        target: file.current_path.clone(),
        message: format!("Showed {} in Explorer.", file.current_name),
    })
}

#[tauri::command(rename_all = "camelCase")]
fn run_master_command(
    command: String,
    selected_file_id: Option<i64>,
    state: State<AppState>,
) -> Result<MasterAgentResponse, String> {
    let lower = command.to_lowercase();
    let conn = connection(&state.db_path)?;

    if lower.contains("what agents")
        || lower.contains("list agents")
        || lower.contains("currently have")
    {
        log_action(
            &conn,
            "User",
            "Master Agent",
            Some(&command),
            Some("list_agents"),
            "route_task",
            Some("agent_registry"),
            None,
            None,
            None,
            "not_required",
            Some("Returned registered agents."),
            None,
        )?;
        return Ok(MasterAgentResponse {
            message: "Here are the registered active and planned agents.".to_string(),
            parsed_intent: Some("list_agents".to_string()),
            routed_agent_id: Some("master-agent".to_string()),
            files: None,
            search_result: None,
            agents: Some(agent_definitions()),
            org_chart: Some(build_org_chart()),
            confirmation: None,
            activity: None,
        });
    }

    if lower.contains("activity") || lower.contains("file agent has been doing") {
        let activity = load_activity(&conn, Some(80))?;
        return Ok(MasterAgentResponse {
            message: "Here is the recent local audit trail.".to_string(),
            parsed_intent: Some("activity_log".to_string()),
            routed_agent_id: Some("master-agent".to_string()),
            files: None,
            search_result: None,
            agents: None,
            org_chart: None,
            confirmation: None,
            activity: Some(activity),
        });
    }

    if lower.contains("rename") {
        if let Some(file_id) = selected_file_id {
            let confirmation = propose_rename_internal(&conn, file_id, Some(&command))?;
            return Ok(MasterAgentResponse {
                message: "I prepared a rename proposal. It needs your confirmation before anything changes.".to_string(),
                parsed_intent: Some("propose_rename".to_string()),
                routed_agent_id: Some("file-finder-organizer-agent".to_string()),
                files: None,
                search_result: None,
                agents: None,
                org_chart: None,
                confirmation: Some(confirmation),
                activity: None,
            });
        }
    }

    let files = load_files(&conn, None)?;
    let filtered = filter_files_for_query(&conn, files, &command)?;
    let result = SearchResult {
        total: filtered.len(),
        files: filtered.clone(),
        query: command.clone(),
        explanation: "The File Finder and Organizer Agent searched local indexed metadata, tags, names, and extracted text.".to_string(),
    };
    log_action(
        &conn,
        "Master Agent",
        "File Finder and Organizer Agent",
        Some(&command),
        Some("search_files"),
        "search_files",
        Some("files"),
        None,
        None,
        None,
        "not_required",
        Some(&format!("Returned {} result(s).", result.total)),
        None,
    )?;

    Ok(MasterAgentResponse {
        message: result.explanation.clone(),
        parsed_intent: Some("search_files".to_string()),
        routed_agent_id: Some("file-finder-organizer-agent".to_string()),
        files: Some(filtered),
        search_result: Some(result),
        agents: None,
        org_chart: None,
        confirmation: None,
        activity: None,
    })
}

#[tauri::command(rename_all = "camelCase")]
fn propose_rename(file_id: i64, state: State<AppState>) -> Result<ConfirmationRequest, String> {
    let conn = connection(&state.db_path)?;
    propose_rename_internal(&conn, file_id, None)
}

#[tauri::command(rename_all = "camelCase")]
fn propose_archive(file_id: i64, state: State<AppState>) -> Result<ConfirmationRequest, String> {
    let conn = connection(&state.db_path)?;
    let file = get_file(&conn, file_id)?;
    let current_path = PathBuf::from(&file.current_path);
    let archive_dir = current_path
        .parent()
        .ok_or_else(|| "File does not have a parent folder.".to_string())?
        .join("_Archive");
    let proposed_path = archive_dir
        .join(&file.current_name)
        .to_string_lossy()
        .to_string();
    let previous_value = json!({
        "currentFilename": file.current_name,
        "currentPath": file.current_path,
        "currentDepartment": file.detected_department
    })
    .to_string();
    let proposed_value = json!({
        "fileId": file_id,
        "proposedFilename": file.current_name,
        "proposedPath": proposed_path,
        "archiveFolderWillBeCreatedIfMissing": true
    })
    .to_string();

    log_action(
        &conn,
        "Master Agent",
        "File Finder and Organizer Agent",
        Some("archive review"),
        Some("propose_archive"),
        "archive_file",
        Some("file"),
        Some(&file_id.to_string()),
        Some(&previous_value),
        Some(&proposed_value),
        "pending",
        Some("Archive proposal is waiting for user confirmation."),
        None,
    )?;
    let action_log_id = conn.last_insert_rowid();
    conn.execute(
        "INSERT INTO user_confirmations (action_log_id, prompt, user_response, created_at)
         VALUES (?1, ?2, NULL, ?3)",
        params![
            action_log_id,
            "Confirm archive move before changing the filesystem.",
            now()
        ],
    )
    .map_err(to_string_error)?;

    Ok(ConfirmationRequest {
        action_log_id,
        prompt: "Confirm archive move".to_string(),
        current_filename: Some(file.current_name.clone()),
        proposed_filename: Some(file.current_name),
        current_path: Some(file.current_path),
        proposed_path: Some(proposed_path),
        current_department: file.detected_department.clone(),
        proposed_department: file.detected_department,
        reason: "Old or unused files are cleaned by archiving first, not deleting. The original is backed up before the move if backups are enabled.".to_string(),
        confidence: 0.66,
        impacted_related_files: Vec::new(),
    })
}

#[tauri::command(rename_all = "camelCase")]
fn propose_standard_file(
    draft: StandardFileDraft,
    state: State<AppState>,
) -> Result<ConfirmationRequest, String> {
    let conn = connection(&state.db_path)?;
    let folder = draft
        .folder_path
        .clone()
        .ok_or_else(|| "Enter a folder path before creating a standard file.".to_string())?;
    let folder_path = PathBuf::from(&folder);
    if !folder_path.is_dir() {
        return Err("The target folder must already exist. Index or create the folder first, then confirm file creation.".to_string());
    }
    let filename = standard_filename_from_draft(&draft);
    let proposed_path = folder_path.join(&filename).to_string_lossy().to_string();
    if Path::new(&proposed_path).exists() {
        return Err("A file with the proposed standard name already exists. Increase the version before creating it.".to_string());
    }
    if !matches!(draft.extension.as_str(), ".md" | ".txt" | ".csv") {
        return Err("Safe file creation currently supports .md, .txt, and .csv starters. Office template creation needs a real document template generator.".to_string());
    }
    let proposed_value = json!({
        "proposedFilename": filename,
        "proposedPath": proposed_path,
        "templateKind": draft.template_kind.clone(),
        "draft": draft.clone()
    })
    .to_string();

    log_action(
        &conn,
        "Master Agent",
        "File Finder and Organizer Agent",
        Some("create standard file"),
        Some("propose_standard_file"),
        "create_standard_file",
        Some("file"),
        None,
        Some("New file"),
        Some(&proposed_value),
        "pending",
        Some("Standard file creation is waiting for user confirmation."),
        None,
    )?;
    let action_log_id = conn.last_insert_rowid();
    conn.execute(
        "INSERT INTO user_confirmations (action_log_id, prompt, user_response, created_at)
         VALUES (?1, ?2, NULL, ?3)",
        params![
            action_log_id,
            "Confirm standard file creation before writing to disk.",
            now()
        ],
    )
    .map_err(to_string_error)?;

    Ok(ConfirmationRequest {
        action_log_id,
        prompt: "Confirm standard file creation".to_string(),
        current_filename: Some("New file".to_string()),
        proposed_filename: Some(filename),
        current_path: Some(folder),
        proposed_path: Some(proposed_path),
        current_department: Some("Unassigned".to_string()),
        proposed_department: Some(draft.department),
        reason: "Generated from the approved nomenclature standard so new work starts in the right format.".to_string(),
        confidence: 0.96,
        impacted_related_files: Vec::new(),
    })
}

#[tauri::command(rename_all = "camelCase")]
fn resolve_confirmation(
    action_log_id: i64,
    confirmed: bool,
    state: State<AppState>,
) -> Result<DashboardState, String> {
    let conn = connection(&state.db_path)?;
    let action = conn
        .query_row(
            "SELECT action_type, target_id, previous_value, proposed_value FROM action_log WHERE id = ?1",
            params![action_log_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<String>>(3)?,
                ))
            },
        )
        .optional()
        .map_err(to_string_error)?;

    if action.is_none() {
        return Err("No pending action was found for this confirmation.".to_string());
    }

    if !confirmed {
        conn.execute(
            "UPDATE action_log SET confirmation_status = 'cancelled', result = 'User cancelled action.' WHERE id = ?1",
            params![action_log_id],
        )
        .map_err(to_string_error)?;
        conn.execute(
            "INSERT INTO user_confirmations (action_log_id, prompt, user_response, created_at, resolved_at) VALUES (?1, ?2, 'cancelled', ?3, ?3)",
            params![action_log_id, "User cancelled pending action.", now()],
        )
        .map_err(to_string_error)?;
        drop(conn);
        return get_dashboard_state(state);
    }

    let (action_type, target_id, previous_value, proposed_value) = action.unwrap();
    let proposed_json: serde_json::Value = serde_json::from_str(
        proposed_value
            .as_deref()
            .ok_or_else(|| "Pending action did not include a proposed value.".to_string())?,
    )
    .map_err(to_string_error)?;

    match action_type.as_str() {
        "rename_file" => execute_confirmed_rename(&conn, action_log_id, target_id, &proposed_json)?,
        "archive_file" => {
            execute_confirmed_archive(&conn, action_log_id, target_id, &proposed_json)?
        }
        "create_standard_file" => {
            execute_confirmed_standard_file(&conn, action_log_id, &proposed_json)?
        }
        _ => return Err("This pending action type is not implemented yet.".to_string()),
    }

    conn.execute(
        "INSERT INTO user_confirmations (action_log_id, prompt, user_response, created_at, resolved_at) VALUES (?1, ?2, 'confirmed', ?3, ?3)",
        params![
            action_log_id,
            previous_value.unwrap_or_else(|| "Action confirmed.".to_string()),
            now()
        ],
    )
    .map_err(to_string_error)?;
    drop(conn);
    get_dashboard_state(state)
}

fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

fn random_urlsafe(bytes: usize) -> String {
    let mut buffer = vec![0_u8; bytes];
    rand::thread_rng().fill_bytes(&mut buffer);
    URL_SAFE_NO_PAD.encode(buffer)
}

fn pkce_challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

fn graph_authority_url(path: &str) -> String {
    format!(
        "https://login.microsoftonline.com/{}/oauth2/v2.0/{}",
        GRAPH_TENANT_ID, path
    )
}

fn graph_token_url() -> String {
    graph_authority_url("token")
}

fn graph_authorize_url(redirect_uri: &str, state: &str, challenge: &str) -> String {
    format!(
        "{}?client_id={}&response_type=code&redirect_uri={}&response_mode=query&scope={}&state={}&code_challenge={}&code_challenge_method=S256&prompt=select_account",
        graph_authority_url("authorize"),
        urlencoding::encode(GRAPH_CLIENT_ID),
        urlencoding::encode(redirect_uri),
        urlencoding::encode(GRAPH_SCOPES),
        urlencoding::encode(state),
        urlencoding::encode(challenge)
    )
}

fn open_external_url(url: &str) -> Result<(), String> {
    Command::new("powershell")
        .arg("-NoProfile")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-Command")
        .arg("Start-Process -FilePath $env:GRAPH_AUTH_URL")
        .env("GRAPH_AUTH_URL", url)
        .spawn()
        .map_err(|error| format!("Could not open Microsoft sign-in in the browser: {error}"))?;
    Ok(())
}

fn graph_token_from_value(
    value: &Value,
    previous_refresh_token: Option<String>,
) -> Result<GraphTokenCache, String> {
    let access_token = value["access_token"]
        .as_str()
        .ok_or_else(|| "Microsoft Graph did not return an access token.".to_string())?
        .to_string();
    let refresh_token = value["refresh_token"]
        .as_str()
        .map(|token| token.to_string())
        .or(previous_refresh_token);
    let expires_in = value["expires_in"].as_i64().unwrap_or(3600);
    Ok(GraphTokenCache {
        access_token,
        refresh_token,
        expires_at: unix_now() + expires_in.saturating_sub(90),
    })
}

fn load_graph_token(conn: &Connection) -> Result<Option<GraphTokenCache>, String> {
    match get_app_setting(conn, GRAPH_TOKEN_SETTING)? {
        Some(value) => serde_json::from_str(&value)
            .map(Some)
            .map_err(to_string_error),
        None => Ok(None),
    }
}

fn save_graph_token(conn: &Connection, token: &GraphTokenCache) -> Result<(), String> {
    let value = serde_json::to_string(token).map_err(to_string_error)?;
    save_app_setting(conn, GRAPH_TOKEN_SETTING, &value)?;
    delete_app_setting(conn, GRAPH_AUTH_ERROR_SETTING)?;
    Ok(())
}

fn exchange_graph_auth_code(
    code: &str,
    redirect_uri: &str,
    verifier: &str,
) -> Result<GraphTokenCache, String> {
    let client = reqwest::blocking::Client::new();
    let response = client
        .post(graph_token_url())
        .form(&[
            ("client_id", GRAPH_CLIENT_ID),
            ("grant_type", "authorization_code"),
            ("code", code),
            ("redirect_uri", redirect_uri),
            ("code_verifier", verifier),
            ("scope", GRAPH_SCOPES),
        ])
        .send()
        .map_err(|error| format!("Graph auth token exchange failed: {error}"))?;
    let status = response.status();
    let value: Value = response
        .json()
        .map_err(|error| format!("Graph auth response was not valid JSON: {error}"))?;
    if !status.is_success() {
        return Err(format!(
            "Graph auth failed: {}",
            graph_error_message(&value)
        ));
    }
    graph_token_from_value(&value, None)
}

fn refresh_graph_token(
    conn: &Connection,
    token: GraphTokenCache,
) -> Result<GraphTokenCache, String> {
    let refresh_token = token.refresh_token.clone().ok_or_else(|| {
        "Graph is not connected yet. Connect Microsoft Graph from the Email page.".to_string()
    })?;
    let client = reqwest::blocking::Client::new();
    let response = client
        .post(graph_token_url())
        .form(&[
            ("client_id", GRAPH_CLIENT_ID),
            ("grant_type", "refresh_token"),
            ("refresh_token", &refresh_token),
            ("scope", GRAPH_SCOPES),
        ])
        .send()
        .map_err(|error| format!("Graph refresh failed: {error}"))?;
    let status = response.status();
    let value: Value = response
        .json()
        .map_err(|error| format!("Graph refresh response was not valid JSON: {error}"))?;
    if !status.is_success() {
        delete_app_setting(conn, GRAPH_TOKEN_SETTING)?;
        return Err(format!(
            "Graph refresh failed: {}",
            graph_error_message(&value)
        ));
    }
    let refreshed = graph_token_from_value(&value, Some(refresh_token))?;
    save_graph_token(conn, &refreshed)?;
    Ok(refreshed)
}

fn graph_access_token(db_path: &Path) -> Result<String, String> {
    let conn = connection(db_path)?;
    let token = load_graph_token(&conn)?.ok_or_else(|| {
        "Graph is not connected yet. Connect Microsoft Graph from the Email page.".to_string()
    })?;
    if token.expires_at <= unix_now() {
        Ok(refresh_graph_token(&conn, token)?.access_token)
    } else {
        Ok(token.access_token)
    }
}

fn has_graph_token(db_path: &Path) -> bool {
    connection(db_path)
        .and_then(|conn| load_graph_token(&conn))
        .map(|token| token.is_some())
        .unwrap_or(false)
}

fn graph_client(access_token: &str) -> reqwest::blocking::Client {
    let mut headers = reqwest::header::HeaderMap::new();
    headers.insert(
        reqwest::header::AUTHORIZATION,
        format!("Bearer {access_token}").parse().unwrap(),
    );
    headers.insert(reqwest::header::ACCEPT, "application/json".parse().unwrap());
    reqwest::blocking::Client::builder()
        .default_headers(headers)
        .build()
        .unwrap_or_else(|_| reqwest::blocking::Client::new())
}

fn graph_get_json(client: &reqwest::blocking::Client, url: &str) -> Result<Value, String> {
    let response = client
        .get(url)
        .header("Prefer", r#"outlook.body-content-type="text""#)
        .send()
        .map_err(|error| format!("Graph GET failed: {error}"))?;
    graph_response_json(response)
}

fn graph_patch_json(
    client: &reqwest::blocking::Client,
    url: &str,
    body: Value,
) -> Result<Value, String> {
    let response = client
        .patch(url)
        .json(&body)
        .send()
        .map_err(|error| format!("Graph PATCH failed: {error}"))?;
    graph_response_json(response)
}

fn graph_post_json(
    client: &reqwest::blocking::Client,
    url: &str,
    body: Value,
) -> Result<Value, String> {
    let response = client
        .post(url)
        .json(&body)
        .send()
        .map_err(|error| format!("Graph POST failed: {error}"))?;
    graph_response_json(response)
}

fn graph_response_json(response: reqwest::blocking::Response) -> Result<Value, String> {
    let status = response.status();
    let text = response
        .text()
        .map_err(|error| format!("Graph response could not be read: {error}"))?;
    let value: Value = if text.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(&text)
            .map_err(|error| format!("Graph response was not valid JSON: {error}: {text}"))?
    };
    if status.is_success() {
        Ok(value)
    } else {
        Err(graph_error_message(&value))
    }
}

fn graph_error_message(value: &Value) -> String {
    value["error"]["message"]
        .as_str()
        .or_else(|| value["error_description"].as_str())
        .or_else(|| value["error"].as_str())
        .unwrap_or("Microsoft Graph returned an unknown error.")
        .to_string()
}

fn graph_path_segment(value: &str) -> String {
    urlencoding::encode(value).to_string()
}

fn graph_profile(client: &reqwest::blocking::Client) -> Result<EmailConnectorProfile, String> {
    let value = graph_get_json(
        client,
        "https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName",
    )?;
    let display_name = value["displayName"]
        .as_str()
        .unwrap_or("Outlook user")
        .to_string();
    let email = value["mail"]
        .as_str()
        .or_else(|| value["userPrincipalName"].as_str())
        .unwrap_or("")
        .to_string();
    Ok(EmailConnectorProfile {
        display_name,
        email,
        last_verified_at: now(),
    })
}

fn graph_folder_kind(folder: &Value) -> Option<String> {
    let well_known = folder["wellKnownName"]
        .as_str()
        .unwrap_or("")
        .to_lowercase();
    let name = folder["displayName"].as_str().unwrap_or("").to_lowercase();
    let kind = match well_known.as_str() {
        "inbox" => "inbox",
        "sentitems" => "sent",
        "drafts" => "drafts",
        "deleteditems" => "deleted",
        "archive" => "archive",
        _ if name == "inbox" => "inbox",
        _ if name == "sent items" => "sent",
        _ if name == "drafts" => "drafts",
        _ if name == "deleted items" => "deleted",
        _ if name == "archive" => "archive",
        _ => "folder",
    };
    Some(kind.to_string())
}

fn graph_email_folder(folder: &Value) -> EmailFolder {
    let name = folder["displayName"]
        .as_str()
        .unwrap_or("Folder")
        .to_string();
    EmailFolder {
        id: folder["id"].as_str().unwrap_or("").to_string(),
        name: name.clone(),
        path: name,
        total_count: folder["totalItemCount"].as_i64().unwrap_or(0),
        unread_count: folder["unreadItemCount"].as_i64().unwrap_or(0),
        kind: graph_folder_kind(folder),
    }
}

fn graph_folders(client: &reqwest::blocking::Client) -> Result<Vec<EmailFolder>, String> {
    let value = graph_get_json(
        client,
        "https://graph.microsoft.com/v1.0/me/mailFolders?$top=100&$select=id,displayName,totalItemCount,unreadItemCount",
    )?;
    Ok(value["value"]
        .as_array()
        .unwrap_or(&Vec::new())
        .iter()
        .map(graph_email_folder)
        .collect())
}

fn graph_selected_folder(
    folders: &[EmailFolder],
    requested_folder_id: Option<String>,
) -> Result<EmailFolder, String> {
    let requested = requested_folder_id
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());

    if let Some(requested_id) = requested {
        if requested_id.eq_ignore_ascii_case("inbox") {
            if let Some(folder) = folders
                .iter()
                .find(|folder| folder.kind.as_deref() == Some("inbox"))
            {
                return Ok(folder.clone());
            }
        }

        if let Some(folder) = folders.iter().find(|folder| folder.id == requested_id) {
            return Ok(folder.clone());
        }

        if let Some(folder) = folders
            .iter()
            .find(|folder| folder.name.eq_ignore_ascii_case(&requested_id))
        {
            return Ok(folder.clone());
        }

        if let Some(folder) = folders
            .iter()
            .find(|folder| folder.kind.as_deref() == Some("inbox"))
        {
            return Ok(folder.clone());
        }
    }

    folders
        .iter()
        .find(|folder| folder.kind.as_deref() == Some("inbox"))
        .or_else(|| folders.first())
        .cloned()
        .ok_or_else(|| "Microsoft Graph did not return any mailbox folders.".to_string())
}

fn graph_message_from_value(
    message: &Value,
    folder_id: Option<String>,
    include_body: bool,
) -> EmailMailboxMessage {
    let from_address = &message["from"]["emailAddress"];
    let to = message["toRecipients"]
        .as_array()
        .unwrap_or(&Vec::new())
        .iter()
        .filter_map(|recipient| {
            recipient["emailAddress"]["address"]
                .as_str()
                .map(|value| value.to_string())
        })
        .collect();
    let importance = match message["importance"].as_str().unwrap_or("normal") {
        "high" => Some("high".to_string()),
        "low" => Some("low".to_string()),
        _ => Some("normal".to_string()),
    };
    let body = if include_body {
        message["body"]["content"]
            .as_str()
            .map(|value| value.to_string())
    } else {
        None
    };
    EmailMailboxMessage {
        id: message["id"].as_str().unwrap_or("").to_string(),
        subject: message["subject"]
            .as_str()
            .unwrap_or("(no subject)")
            .to_string(),
        from: from_address["name"].as_str().unwrap_or("").to_string(),
        from_email: from_address["address"].as_str().unwrap_or("").to_string(),
        to,
        preview: message["bodyPreview"].as_str().unwrap_or("").to_string(),
        received_at: message["receivedDateTime"]
            .as_str()
            .unwrap_or("")
            .to_string(),
        is_read: message["isRead"].as_bool().unwrap_or(false),
        has_attachments: message["hasAttachments"].as_bool().unwrap_or(false),
        categories: message["categories"]
            .as_array()
            .unwrap_or(&Vec::new())
            .iter()
            .filter_map(|category| category.as_str().map(|value| value.to_string()))
            .collect(),
        importance,
        body,
        attachments: None,
        folder_id: folder_id.or_else(|| {
            message["parentFolderId"]
                .as_str()
                .map(|value| value.to_string())
        }),
        web_link: message["webLink"].as_str().map(|value| value.to_string()),
    }
}

fn graph_sync_mailbox_blocking(
    db_path: PathBuf,
    offset: i64,
    limit: i64,
    folder_id: Option<String>,
) -> Result<OutlookMailboxSyncResult, String> {
    let access_token = graph_access_token(&db_path)?;
    let client = graph_client(&access_token);
    let profile = graph_profile(&client)?;
    let folders = graph_folders(&client)?;
    let selected = graph_selected_folder(&folders, folder_id)?;
    let messages_url = format!(
        "https://graph.microsoft.com/v1.0/me/mailFolders/{}/messages?$top={}&$skip={}&$orderby=receivedDateTime%20desc&$select=id,subject,from,toRecipients,bodyPreview,receivedDateTime,isRead,hasAttachments,categories,importance,webLink,parentFolderId",
        graph_path_segment(&selected.id),
        limit.clamp(1, 100),
        offset.max(0)
    );
    let message_page = graph_get_json(&client, &messages_url)?;
    let messages = message_page["value"]
        .as_array()
        .unwrap_or(&Vec::new())
        .iter()
        .map(|message| graph_message_from_value(message, Some(selected.id.clone()), false))
        .collect();
    Ok(OutlookMailboxSyncResult {
        profile,
        folders,
        folder_id: Some(selected.id),
        folder_name: Some(selected.name),
        messages,
        total_count: selected.total_count,
        offset,
        limit,
        source: "graph".to_string(),
    })
}

fn graph_attachments(
    client: &reqwest::blocking::Client,
    message_id: &str,
) -> Result<Vec<EmailAttachment>, String> {
    let url = format!(
        "https://graph.microsoft.com/v1.0/me/messages/{}/attachments?$select=id,name,size,contentType",
        graph_path_segment(message_id)
    );
    let value = graph_get_json(client, &url)?;
    Ok(value["value"]
        .as_array()
        .unwrap_or(&Vec::new())
        .iter()
        .map(|attachment| EmailAttachment {
            id: attachment["id"].as_str().unwrap_or("").to_string(),
            name: attachment["name"].as_str().unwrap_or("").to_string(),
            size: attachment["size"].as_i64().unwrap_or(0),
            content_type: attachment["contentType"]
                .as_str()
                .map(|value| value.to_string()),
        })
        .collect())
}

fn graph_fetch_message_details_blocking(
    db_path: PathBuf,
    message_id: String,
) -> Result<OutlookMessageDetailsResult, String> {
    let access_token = graph_access_token(&db_path)?;
    let client = graph_client(&access_token);
    let url = format!(
        "https://graph.microsoft.com/v1.0/me/messages/{}?$select=id,subject,from,toRecipients,bodyPreview,receivedDateTime,isRead,hasAttachments,categories,importance,webLink,parentFolderId,body",
        graph_path_segment(&message_id)
    );
    let value = graph_get_json(&client, &url)?;
    let mut message = graph_message_from_value(&value, None, true);
    let attachments = if message.has_attachments {
        graph_attachments(&client, &message_id)?
    } else {
        Vec::new()
    };
    message.attachments = Some(attachments.clone());
    let body = message.body.clone().unwrap_or_default();
    Ok(OutlookMessageDetailsResult {
        message,
        attachments,
        body,
    })
}

fn graph_recipients(to: &str) -> Vec<Value> {
    to.split([';', ','])
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|address| {
            let parsed_address = address
                .split_once('<')
                .and_then(|(_, rest)| rest.split_once('>').map(|(email, _)| email.trim()))
                .filter(|value| !value.is_empty())
                .unwrap_or(address);
            json!({ "emailAddress": { "address": parsed_address } })
        })
        .collect()
}

fn graph_message_payload(draft: &EmailDraft) -> Value {
    json!({
        "subject": draft.subject,
        "body": {
            "contentType": "Text",
            "content": draft.body
        },
        "toRecipients": graph_recipients(&draft.to)
    })
}

fn graph_create_draft_blocking(
    db_path: PathBuf,
    draft: EmailDraft,
) -> Result<OutlookDraftResult, String> {
    let access_token = graph_access_token(&db_path)?;
    let client = graph_client(&access_token);
    let created = if let Some(source_id) = draft
        .source_message_id
        .as_deref()
        .filter(|value| !value.is_empty())
    {
        let url = format!(
            "https://graph.microsoft.com/v1.0/me/messages/{}/createReply",
            graph_path_segment(source_id)
        );
        let reply = graph_post_json(&client, &url, json!({}))?;
        let draft_id = reply["id"]
            .as_str()
            .ok_or_else(|| "Graph did not return a reply draft id.".to_string())?;
        let patch_url = format!(
            "https://graph.microsoft.com/v1.0/me/messages/{}",
            graph_path_segment(draft_id)
        );
        graph_patch_json(
            &client,
            &patch_url,
            json!({ "body": { "contentType": "Text", "content": draft.body } }),
        )?
    } else {
        graph_post_json(
            &client,
            "https://graph.microsoft.com/v1.0/me/messages",
            graph_message_payload(&draft),
        )?
    };
    Ok(OutlookDraftResult {
        draft_id: created["id"].as_str().map(|value| value.to_string()),
        subject: created["subject"]
            .as_str()
            .unwrap_or(&draft.subject)
            .to_string(),
        web_link: created["webLink"].as_str().map(|value| value.to_string()),
        result: format!(
            "Saved Microsoft Graph draft: {}. Open Outlook Drafts if it does not appear immediately.",
            created["subject"].as_str().unwrap_or(&draft.subject)
        ),
    })
}

fn graph_send_draft_blocking(
    db_path: PathBuf,
    draft: EmailDraft,
) -> Result<OutlookDraftResult, String> {
    let access_token = graph_access_token(&db_path)?;
    let client = graph_client(&access_token);
    if let Some(source_id) = draft
        .source_message_id
        .as_deref()
        .filter(|value| !value.is_empty())
    {
        let url = format!(
            "https://graph.microsoft.com/v1.0/me/messages/{}/reply",
            graph_path_segment(source_id)
        );
        graph_post_json(&client, &url, json!({ "comment": draft.body }))?;
    } else {
        graph_post_json(
            &client,
            "https://graph.microsoft.com/v1.0/me/sendMail",
            json!({
                "message": graph_message_payload(&draft),
                "saveToSentItems": true
            }),
        )?;
    }
    Ok(OutlookDraftResult {
        draft_id: None,
        subject: draft.subject.clone(),
        web_link: None,
        result: format!("Sent Microsoft Graph email: {}", draft.subject),
    })
}

fn graph_archive_folder_id(db_path: &Path, fallback_folders: Option<Vec<EmailFolder>>) -> String {
    if let Some(folders) = fallback_folders {
        if let Some(folder) = folders
            .into_iter()
            .find(|folder| folder.kind.as_deref() == Some("archive"))
        {
            return folder.id;
        }
    }
    if let Ok(access_token) = graph_access_token(db_path) {
        let client = graph_client(&access_token);
        if let Ok(folders) = graph_folders(&client) {
            if let Some(folder) = folders
                .into_iter()
                .find(|folder| folder.kind.as_deref() == Some("archive"))
            {
                return folder.id;
            }
        }
    }
    "archive".to_string()
}

fn graph_message_categories(
    client: &reqwest::blocking::Client,
    message_id: &str,
) -> Result<Vec<String>, String> {
    let url = format!(
        "https://graph.microsoft.com/v1.0/me/messages/{}?$select=categories",
        graph_path_segment(message_id)
    );
    let value = graph_get_json(client, &url)?;
    Ok(value["categories"]
        .as_array()
        .unwrap_or(&Vec::new())
        .iter()
        .filter_map(|category| category.as_str().map(|value| value.to_string()))
        .collect())
}

fn graph_message_action_blocking(
    db_path: PathBuf,
    request: OutlookMessageActionRequest,
) -> Result<OutlookMessageActionResult, String> {
    if matches!(request.action.as_str(), "delete" | "archive" | "move")
        && request.confirmed != Some(true)
    {
        return Err("Confirm this Outlook action before applying it.".to_string());
    }
    let access_token = graph_access_token(&db_path)?;
    let client = graph_client(&access_token);
    let message_url = format!(
        "https://graph.microsoft.com/v1.0/me/messages/{}",
        graph_path_segment(&request.message_id)
    );
    match request.action.as_str() {
        "mark_read" => {
            graph_patch_json(&client, &message_url, json!({ "isRead": true }))?;
            Ok(OutlookMessageActionResult {
                message_id: request.message_id,
                action: request.action,
                result: "Marked Microsoft Graph message as read.".to_string(),
                removed_from_current_view: Some(false),
                is_read: Some(true),
                categories: None,
            })
        }
        "mark_unread" => {
            graph_patch_json(&client, &message_url, json!({ "isRead": false }))?;
            Ok(OutlookMessageActionResult {
                message_id: request.message_id,
                action: request.action,
                result: "Marked Microsoft Graph message as unread.".to_string(),
                removed_from_current_view: Some(false),
                is_read: Some(false),
                categories: None,
            })
        }
        "delete" => {
            graph_response_json(
                client
                    .delete(&message_url)
                    .send()
                    .map_err(|error| format!("Graph delete failed: {error}"))?,
            )?;
            Ok(OutlookMessageActionResult {
                message_id: request.message_id,
                action: request.action,
                result: "Deleted Microsoft Graph message.".to_string(),
                removed_from_current_view: Some(true),
                is_read: None,
                categories: None,
            })
        }
        "archive" | "move" => {
            let destination_id = if request.action == "archive" {
                graph_archive_folder_id(&db_path, None)
            } else {
                request
                    .target_folder_id
                    .clone()
                    .ok_or_else(|| "Choose a target folder before moving.".to_string())?
            };
            graph_post_json(
                &client,
                &format!("{message_url}/move"),
                json!({ "destinationId": destination_id }),
            )?;
            Ok(OutlookMessageActionResult {
                message_id: request.message_id,
                action: request.action.clone(),
                result: if request.action == "archive" {
                    "Archived Microsoft Graph message.".to_string()
                } else {
                    "Moved Microsoft Graph message.".to_string()
                },
                removed_from_current_view: Some(true),
                is_read: None,
                categories: None,
            })
        }
        "add_category" => {
            let category = request
                .category
                .clone()
                .filter(|value| !value.trim().is_empty())
                .ok_or_else(|| "Enter a category before applying it.".to_string())?;
            let mut categories = graph_message_categories(&client, &request.message_id)?;
            if !categories.iter().any(|value| value == &category) {
                categories.push(category);
            }
            graph_patch_json(&client, &message_url, json!({ "categories": categories }))?;
            let updated_categories = graph_message_categories(&client, &request.message_id)?;
            Ok(OutlookMessageActionResult {
                message_id: request.message_id,
                action: request.action,
                result: "Added Microsoft Graph category.".to_string(),
                removed_from_current_view: Some(false),
                is_read: None,
                categories: Some(updated_categories),
            })
        }
        "clear_categories" => {
            graph_patch_json(&client, &message_url, json!({ "categories": [] }))?;
            Ok(OutlookMessageActionResult {
                message_id: request.message_id,
                action: request.action,
                result: "Cleared Microsoft Graph categories.".to_string(),
                removed_from_current_view: Some(false),
                is_read: None,
                categories: Some(Vec::new()),
            })
        }
        "open" => Ok(OutlookMessageActionResult {
            message_id: request.message_id,
            action: request.action,
            result: "Open the message from the Outlook web link in the dashboard.".to_string(),
            removed_from_current_view: Some(false),
            is_read: None,
            categories: None,
        }),
        _ => Err(format!("Unsupported Outlook action: {}", request.action)),
    }
}

#[tauri::command]
fn get_graph_connection_status(state: State<AppState>) -> Result<GraphConnectionStatus, String> {
    let conn = connection(&state.db_path)?;
    let token = load_graph_token(&conn)?;
    let last_error = get_app_setting(&conn, GRAPH_AUTH_ERROR_SETTING)?;
    let authenticated = token.is_some();
    let profile = if authenticated {
        match graph_access_token(&state.db_path) {
            Ok(access_token) => graph_profile(&graph_client(&access_token)).ok(),
            Err(_) => None,
        }
    } else {
        None
    };
    Ok(GraphConnectionStatus {
        configured: true,
        authenticated,
        tenant_id: GRAPH_TENANT_ID.to_string(),
        client_id: GRAPH_CLIENT_ID.to_string(),
        scopes: GRAPH_SCOPES
            .split_whitespace()
            .map(|scope| scope.to_string())
            .collect(),
        profile,
        last_error: last_error.clone(),
        label: if authenticated {
            "Microsoft Graph mail is connected.".to_string()
        } else {
            "Microsoft Graph mail is configured but not connected in this app session.".to_string()
        },
    })
}

#[tauri::command(rename_all = "camelCase")]
fn get_app_runtime_info(state: State<AppState>) -> Result<AppRuntimeInfo, String> {
    let executable_path = std::env::current_exe()
        .map(|path| path.to_string_lossy().to_string())
        .unwrap_or_else(|_| "Unknown executable path".to_string());
    let database_path = state.db_path.to_string_lossy().to_string();
    let data_dir = state
        .db_path
        .parent()
        .map(|path| path.to_string_lossy().to_string())
        .unwrap_or_else(|| "Unknown data directory".to_string());
    let runtime = if executable_path
        .to_lowercase()
        .contains("\\temp\\master-agent-dashboard-tauri-target\\debug\\")
    {
        "desktop-dev"
    } else {
        "installed-desktop"
    };
    Ok(AppRuntimeInfo {
        app_name: "Master Agent Dashboard".to_string(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        executable_path,
        database_path,
        data_dir,
        runtime: runtime.to_string(),
    })
}

#[tauri::command]
fn start_graph_auth(state: State<AppState>) -> Result<GraphAuthStartResult, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|error| format!("Could not start local Graph auth listener: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();
    let redirect_uri = format!("http://localhost:{port}");
    let verifier = random_urlsafe(48);
    let challenge = pkce_challenge(&verifier);
    let auth_state = random_urlsafe(24);
    let auth_url = graph_authorize_url(&redirect_uri, &auth_state, &challenge);
    open_external_url(&auth_url)?;
    let db_path = state.db_path.clone();
    let redirect_for_thread = redirect_uri.clone();
    let state_for_thread = auth_state.clone();
    thread::spawn(move || {
        let result = handle_graph_auth_redirect(listener, &state_for_thread)
            .and_then(|code| exchange_graph_auth_code(&code, &redirect_for_thread, &verifier))
            .and_then(|token| {
                let conn = connection(&db_path)?;
                save_graph_token(&conn, &token)
            });
        if let Err(error) = result {
            if let Ok(conn) = connection(&db_path) {
                let _ = save_app_setting(&conn, GRAPH_AUTH_ERROR_SETTING, &error);
            }
        }
    });
    Ok(GraphAuthStartResult {
        auth_url,
        redirect_uri,
        state: auth_state,
        message: "Opened Microsoft sign-in. Complete the browser flow, then return to the dashboard and sync Outlook.".to_string(),
    })
}

fn handle_graph_auth_redirect(
    listener: TcpListener,
    expected_state: &str,
) -> Result<String, String> {
    listener
        .set_nonblocking(false)
        .map_err(|error| error.to_string())?;
    let (mut stream, _) = listener
        .accept()
        .map_err(|error| format!("Graph auth redirect was not received: {error}"))?;
    let mut buffer = [0_u8; 8192];
    let size = stream
        .read(&mut buffer)
        .map_err(|error| format!("Could not read Graph auth redirect: {error}"))?;
    let request = String::from_utf8_lossy(&buffer[..size]);
    let first_line = request
        .lines()
        .next()
        .ok_or_else(|| "Graph auth redirect was empty.".to_string())?;
    let target = first_line
        .split_whitespace()
        .nth(1)
        .ok_or_else(|| "Graph auth redirect was malformed.".to_string())?;
    let query = target.split_once('?').map(|(_, query)| query).unwrap_or("");
    let mut code = None;
    let mut returned_state = None;
    let mut error = None;
    for pair in query.split('&') {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        let decoded = urlencoding::decode(value)
            .map_err(|decode_error| decode_error.to_string())?
            .to_string();
        match key {
            "code" => code = Some(decoded),
            "state" => returned_state = Some(decoded),
            "error" => error = Some(decoded),
            _ => {}
        }
    }
    let response_body = if error.is_some() {
        "<html><body><h1>Graph connection failed</h1><p>You can close this window and return to the dashboard.</p></body></html>"
    } else {
        "<html><body><h1>Graph connected</h1><p>You can close this window and return to the dashboard.</p></body></html>"
    };
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\n\r\n{}",
        response_body.len(),
        response_body
    );
    let _ = stream.write_all(response.as_bytes());
    if let Some(error) = error {
        return Err(format!("Microsoft sign-in returned {error}."));
    }
    if returned_state.as_deref() != Some(expected_state) {
        return Err("Microsoft sign-in state did not match; refusing the token.".to_string());
    }
    code.ok_or_else(|| "Microsoft sign-in did not return an authorization code.".to_string())
}

fn normalize_claude_model(value: &str) -> String {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return DEFAULT_CLAUDE_EMAIL_MODEL.to_string();
    }
    if trimmed.starts_with("claude-") {
        return trimmed.to_string();
    }

    let normalized = trimmed.to_ascii_lowercase().replace(['_', '-'], " ");
    if normalized.contains("haiku") && normalized.contains("4.5") {
        return "claude-haiku-4-5".to_string();
    }
    if normalized.contains("opus") {
        if normalized.contains("4.8") || normalized.contains("latest") {
            return "claude-opus-4-8".to_string();
        }
        if normalized.contains("4.7") {
            return "claude-opus-4-7".to_string();
        }
        if normalized.contains("4.6") {
            return "claude-opus-4-6".to_string();
        }
        return "claude-opus-4-8".to_string();
    }
    if normalized.contains("sonnet") {
        if normalized.contains("4.5") {
            return "claude-sonnet-4-5".to_string();
        }
        return DEFAULT_CLAUDE_EMAIL_MODEL.to_string();
    }

    DEFAULT_CLAUDE_EMAIL_MODEL.to_string()
}

fn email_ai_model(conn: &Connection) -> Result<String, String> {
    let model = get_app_setting(conn, EMAIL_AI_MODEL_SETTING)?
        .filter(|value| !value.trim().is_empty())
        .or_else(|| std::env::var("ANTHROPIC_EMAIL_MODEL").ok())
        .or_else(|| std::env::var("CLAUDE_EMAIL_MODEL").ok())
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_CLAUDE_EMAIL_MODEL.to_string());
    Ok(normalize_claude_model(&model))
}

fn email_ai_api_key(conn: &Connection) -> Result<Option<(String, String)>, String> {
    if let Some(value) =
        get_app_setting(conn, EMAIL_AI_API_KEY_SETTING)?.filter(|value| !value.trim().is_empty())
    {
        return Ok(Some((value, "settings".to_string())));
    }
    if let Ok(value) = std::env::var("ANTHROPIC_API_KEY") {
        if !value.trim().is_empty() {
            return Ok(Some((value, "environment".to_string())));
        }
    }
    Ok(None)
}

fn anthropic_key_validation_message(api_key: &str, source: &str) -> Option<String> {
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        return Some(
            "Claude API is not configured. Add an Anthropic API key in Settings.".to_string(),
        );
    }
    if !trimmed.starts_with("sk-ant-") {
        return Some(format!(
            "Claude API has a saved {source} key, but it does not look like an Anthropic API key. Paste an Anthropic key that starts with sk-ant- in Settings."
        ));
    }
    if trimmed.len() < 40 {
        return Some(format!(
            "Claude API has a saved {source} key, but it is shorter than expected. Paste the full Anthropic API key in Settings."
        ));
    }
    None
}

fn openai_status(conn: &Connection) -> Result<OpenAiConnectionStatus, String> {
    let model = email_ai_model(conn)?;
    match email_ai_api_key(conn)? {
        Some((api_key, source)) => {
            if let Some(label) = anthropic_key_validation_message(&api_key, &source) {
                return Ok(OpenAiConnectionStatus {
                    configured: true,
                    ready: false,
                    model,
                    source,
                    label: format!("{label} Local fallback summaries and reply drafts are still available."),
                });
            }
            Ok(OpenAiConnectionStatus {
                configured: true,
                ready: true,
                model: model.clone(),
                source,
                label: format!(
                    "Claude API is ready for AI Hub, files, and email using {model}."
                ),
            })
        }
        None => Ok(OpenAiConnectionStatus {
            configured: false,
            ready: false,
            model,
            source: "missing".to_string(),
            label: "Claude API is not configured. Email can still use local fallback summaries and reply drafts."
                .to_string(),
        }),
    }
}

fn format_email_for_ai(
    message: &EmailMailboxMessage,
    profile: Option<&EmailConnectorProfile>,
) -> String {
    let attachments = message
        .attachments
        .as_ref()
        .map(|items| {
            items
                .iter()
                .map(|attachment| format!("{} ({} bytes)", attachment.name, attachment.size))
                .collect::<Vec<_>>()
                .join("; ")
        })
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| {
            if message.has_attachments {
                "Attachment metadata not loaded.".to_string()
            } else {
                "None".to_string()
            }
        });
    let body = message
        .body
        .as_deref()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or(&message.preview);
    let body = truncate(body, 60000);
    format!(
        "Dashboard user: {}\nDashboard email: {}\nMessage id: {}\nFrom: {} <{}>\nTo: {}\nReceived: {}\nSubject: {}\nImportance: {}\nCategories: {}\nAttachments: {}\n\nFull email/thread body:\n{}",
        profile.map(|value| value.display_name.as_str()).unwrap_or("Ethan"),
        profile.map(|value| value.email.as_str()).unwrap_or(""),
        message.id,
        message.from,
        message.from_email,
        message.to.join(", "),
        message.received_at,
        message.subject,
        message.importance.as_deref().unwrap_or("normal"),
        message.categories.join(", "),
        attachments,
        body
    )
}

fn email_ai_prompt(
    action: &str,
    message: &EmailMailboxMessage,
    profile: Option<&EmailConnectorProfile>,
) -> Result<String, String> {
    let context = format_email_for_ai(message, profile);
    match action {
        "summary" => Ok(format!(
            "Review the complete Outlook email/thread below. Treat the top/latest message as the primary item, but use quoted history when it changes context.\n\
             Summarize it in plain, natural business language for Ethan.\n\
             Include concrete asks, decisions, deadlines, dates, names, owners, commitments, numbers, document references, attachments, and important context.\n\
             Ignore boilerplate disclaimers and signatures unless they change the meaning.\n\
             Do not use markdown tables, numbered outlines, labels like 'Summary:' or 'Key details:', or long bullet dumps.\n\
             Write 2 to 4 short paragraphs max.\n\
             First paragraph: what the email is about and why it matters.\n\
             Second paragraph: the specific ask, deadline, decision, or context Ethan needs to know.\n\
             Final paragraph: state the recommended next step in plain language. If no action is needed, say so clearly.\n\n{}",
            context
        )),
        "reply" => Ok(format!(
            "Review the complete Outlook email/thread below before drafting.\n\
             Identify the latest sender's ask, the thread history, any deadlines, attachments, decisions, and whether Ethan is the right person to respond.\n\
             Draft a professional, concise, friendly reply from Ethan that responds directly to the actual latest email and uses the thread context.\n\
             Write it as an actual ready-to-send email, not analysis, options, questions, or a template.\n\
             Do not write a generic acknowledgement such as 'Thanks, received.'\n\
             Do not invent facts, promises, dates, availability, approvals, documents, or attachments that are not supported by the email.\n\
             Do not ask clarifying questions. If a specific fact is missing, acknowledge what Ethan can do next without guessing, such as reviewing the item, following up, or confirming after checking.\n\
             If the message asks for action, address that action directly and include the most practical next step supported by the thread.\n\
             If the thread does not require a substantive response, still draft a brief useful reply that closes the loop or confirms the next step. Do not say 'no reply is recommended.'\n\
             Return only the reply body, ready to paste into Outlook. Include an appropriate greeting and a closing with Ethan's name.\n\n{}",
            context
        )),
        _ => Err("Unsupported email AI action.".to_string()),
    }
}

fn email_ai_system_prompt(action: &str) -> &'static str {
    match action {
        "summary" => {
            "You are a careful executive email assistant. You read full Outlook threads, separate the latest message from quoted history, and produce faithful summaries without inventing details."
        }
        "reply" => {
            "You are a careful executive email reply drafter for Ethan. You write actual ready-to-send replies grounded in the provided email thread. Never produce generic filler, questions, analysis, or unsupported facts."
        }
        _ => "You are a careful executive email assistant.",
    }
}

fn anthropic_response_text(value: &Value) -> Option<String> {
    let mut parts = Vec::new();
    if let Some(content_blocks) = value["content"].as_array() {
        for content in content_blocks {
            if content["type"].as_str() != Some("text") {
                continue;
            }
            if let Some(text) = content["text"].as_str() {
                let trimmed = text.trim();
                if !trimmed.is_empty() {
                    parts.push(trimmed.to_string());
                }
            }
        }
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("\n\n"))
    }
}

fn local_email_body(message: &EmailMailboxMessage) -> String {
    message
        .body
        .as_deref()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or(&message.preview)
        .trim()
        .to_string()
}

fn compact_line(value: &str, max_len: usize) -> String {
    let compact = value.split_whitespace().collect::<Vec<_>>().join(" ");
    truncate(&compact, max_len).to_string()
}

fn sentence_candidates(value: &str) -> Vec<String> {
    value
        .split_terminator(['.', '!', '?', '\n'])
        .map(|part| compact_line(part, 220))
        .filter(|part| part.len() > 12)
        .take(6)
        .collect()
}

fn local_action_candidates(value: &str) -> Vec<String> {
    let action_terms = [
        "please",
        "need",
        "needs",
        "action",
        "review",
        "send",
        "provide",
        "confirm",
        "approve",
        "deadline",
        "due",
        "follow up",
        "question",
        "?",
    ];
    value
        .lines()
        .map(|line| compact_line(line, 220))
        .filter(|line| {
            let lower = line.to_ascii_lowercase();
            line.len() > 10 && action_terms.iter().any(|term| lower.contains(term))
        })
        .take(4)
        .collect()
}

fn local_email_summary(message: &EmailMailboxMessage) -> String {
    let body = local_email_body(message);
    let sentences = sentence_candidates(&body);
    let actions = local_action_candidates(&body);
    let overview = sentences
        .first()
        .cloned()
        .unwrap_or_else(|| compact_line(&message.preview, 220));
    let detail_text = if sentences.len() > 1 {
        sentences
            .iter()
            .skip(1)
            .take(2)
            .cloned()
            .collect::<Vec<_>>()
            .join(" ")
    } else {
        "No additional body details were available in the synced message.".to_string()
    };
    let action_text = if actions.is_empty() {
        "No explicit action was detected locally, so Ethan should review the original email before acting."
            .to_string()
    } else {
        format!("The likely next step is to address this item: {}", actions[0])
    };
    let attachment_note = if message.has_attachments {
        message
            .attachments
            .as_ref()
            .map(|items| {
                items
                    .iter()
                    .map(|attachment| attachment.name.clone())
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| "Attachment metadata is present but not fully loaded.".to_string())
    } else {
        "None".to_string()
    };
    format!(
        "{overview}\n\nThis came from {} <{}> on {} about \"{}\". Attachments: {}. {}\n\n{} This was generated locally because Claude was unavailable.",
        message.from,
        message.from_email,
        message.received_at,
        message.subject,
        attachment_note,
        detail_text,
        action_text
    )
}

fn sender_first_name(message: &EmailMailboxMessage) -> String {
    message
        .from
        .split_whitespace()
        .next()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or("there")
        .trim_matches(|value: char| !value.is_alphanumeric())
        .to_string()
}

fn local_email_reply(message: &EmailMailboxMessage) -> String {
    let body = local_email_body(message);
    let actions = local_action_candidates(&body);
    let body_excerpt = compact_line(&body, 260);
    let response_block = if actions.is_empty() {
        "I have this and will review the details so I can close the loop appropriately.".to_string()
    } else {
        format!(
            "I see the key point from the thread: {} I will use that as the next step and follow through accordingly.",
            compact_line(&actions[0], 180)
        )
    };
    let attachment_note = if message.has_attachments {
        "I also see attachment context and will account for it before finalizing."
    } else {
        ""
    };
    format!(
        "Hi {},\n\nThanks for sending this over. {response_block} {attachment_note}\n\nFor context, I am looking at \"{}\" and the synced thread text says: \"{}\"\n\nBest,\nEthan\n\n[Local fallback draft because Claude was unavailable. This is not an AI-reviewed response; please review against the original email before sending.]",
        sender_first_name(message),
        message.subject,
        body_excerpt
    )
}

fn local_email_ai_result(
    action: String,
    message: EmailMailboxMessage,
    model: String,
) -> Result<EmailAiResult, String> {
    let text = match action.as_str() {
        "summary" => local_email_summary(&message),
        "reply" => local_email_reply(&message),
        _ => return Err("Unsupported email AI action.".to_string()),
    };
    Ok(EmailAiResult {
        action,
        message_id: message.id,
        text,
        model,
        source: "local_fallback".to_string(),
    })
}

/// Outcome of a single Claude Messages API call, shared by the email AI features
/// so they all use the exact same connection (key, endpoint, model, parsing).
enum ClaudeCallResult {
    /// Claude returned usable text.
    Text(String),
    /// A soft failure (network error, non-2xx such as a billing/credit error, or
    /// an empty response) — callers should use their local fallback.
    FellBack(String),
    /// A hard error worth surfacing to the UI.
    Failed(String),
}

fn anthropic_generate(
    api_key: &str,
    model: &str,
    system: &str,
    user_prompt: &str,
    max_tokens: u32,
) -> ClaudeCallResult {
    let client = match reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(25))
        .build()
    {
        Ok(client) => client,
        Err(error) => {
            return ClaudeCallResult::Failed(format!(
                "Claude email AI client could not start: {error}"
            ))
        }
    };
    let payload = json!({
        "model": model,
        "system": system,
        "messages": [
            {
                "role": "user",
                "content": user_prompt
            }
        ],
        "max_tokens": max_tokens
    });
    // Transient network failures (a dropped connection or a momentary DNS/TLS
    // hiccup on the corporate network) otherwise send the user straight to a
    // local draft. Retry the send a couple of times with a short backoff before
    // giving up, so a single blip no longer loses the Claude response.
    let mut attempt = 0u32;
    let response = loop {
        attempt += 1;
        match client
            .post("https://api.anthropic.com/v1/messages")
            .header("x-api-key", api_key)
            .header("anthropic-version", ANTHROPIC_VERSION)
            .json(&payload)
            .send()
        {
            Ok(response) => break response,
            Err(_) if attempt < 3 => {
                std::thread::sleep(Duration::from_millis(600 * u64::from(attempt)));
                continue;
            }
            Err(error) => {
                return ClaudeCallResult::FellBack(format!(
                    "Claude request could not reach Anthropic after 3 attempts: {error}"
                ))
            }
        }
    };
    let status = response.status();
    let text = match response.text() {
        Ok(text) => text,
        Err(error) => {
            return ClaudeCallResult::Failed(format!("Claude response could not be read: {error}"))
        }
    };
    let value: Value = match serde_json::from_str(&text) {
        Ok(value) => value,
        Err(error) => {
            return ClaudeCallResult::Failed(format!(
                "Claude response was not valid JSON: {error}: {text}"
            ))
        }
    };
    if !status.is_success() {
        let api_message = value
            .get("error")
            .and_then(|error| error.get("message"))
            .and_then(Value::as_str)
            .unwrap_or(text.as_str());
        return ClaudeCallResult::FellBack(format!(
            "Claude API returned HTTP {}: {}",
            status.as_u16(),
            api_message
        ));
    }
    match anthropic_response_text(&value) {
        Some(generated) => ClaudeCallResult::Text(generated),
        None => ClaudeCallResult::FellBack(
            "Claude response did not contain usable text content.".to_string(),
        ),
    }
}

fn generate_email_ai_blocking(
    db_path: PathBuf,
    action: String,
    message: EmailMailboxMessage,
    profile: Option<EmailConnectorProfile>,
) -> Result<EmailAiResult, String> {
    let conn = connection(&db_path)?;
    let model = email_ai_model(&conn)?;
    let Some((api_key, _)) = email_ai_api_key(&conn)? else {
        return local_email_ai_result(action, message, "local-fallback".to_string());
    };
    if anthropic_key_validation_message(&api_key, "settings or environment").is_some() {
        return local_email_ai_result(action, message, "local-fallback".to_string());
    }
    let prompt = email_ai_prompt(&action, &message, profile.as_ref())?;
    let max_tokens: u32 = if action == "summary" { 1200 } else { 700 };
    match anthropic_generate(
        &api_key,
        &model,
        email_ai_system_prompt(&action),
        &prompt,
        max_tokens,
    ) {
        ClaudeCallResult::Text(generated) => Ok(EmailAiResult {
            action,
            message_id: message.id,
            text: generated,
            model,
            source: "anthropic".to_string(),
        }),
        ClaudeCallResult::FellBack(_) => {
            local_email_ai_result(action, message, "local-fallback".to_string())
        }
        ClaudeCallResult::Failed(error) => Err(error),
    }
}

fn compose_email_system_prompt() -> &'static str {
    "You are an expert executive assistant who drafts polished, professional emails for the user. \
     Turn the user's rough notes or instructions into a clear, well-structured, ready-to-send email \
     written in a professional, concise, and friendly voice. \
     Use only information the instruction supports. Never invent facts, names, dates, times, \
     commitments, numbers, prices, or attachments; when a required specific is missing, insert a \
     clearly marked [PLACEHOLDER] for the user to fill in rather than guessing."
}

fn compose_email_prompt(instruction: &str, profile: Option<&EmailConnectorProfile>) -> String {
    let sender = profile
        .map(|value| value.display_name.as_str())
        .unwrap_or("Ethan");
    format!(
        "Write a complete email based on the instruction below.\n\
         Return EXACTLY this format, with nothing before or after it:\n\
         To: <recipient email address only if the instruction provides one, otherwise leave blank>\n\
         Subject: <a concise, specific subject line>\n\
         \n\
         <the full email body, including a greeting and a sign-off from {sender}>\n\n\
         Rules:\n\
         - Keep it professional, concise, and friendly.\n\
         - Use only information supported by the instruction. Do not invent facts, names, dates, numbers, or attachments.\n\
         - The To line must contain a real email address. If the instruction only names a person without an email address, leave To blank.\n\
         - For any specific detail the instruction does not provide, insert a [PLACEHOLDER] the user can fill in.\n\
         - Output only the email in the format above; do not add commentary or explain your choices.\n\n\
         Instruction:\n{instruction}",
        sender = sender,
        instruction = instruction
    )
}

/// Split Claude's composed email into (to, subject, body). Tolerant of a missing
/// To/Subject header or of the model returning a bare body.
fn parse_composed_email(text: &str) -> (String, String, String) {
    let mut to = String::new();
    let mut subject = String::new();
    let mut body_lines: Vec<&str> = Vec::new();
    let mut headers_done = false;
    for line in text.lines() {
        if headers_done {
            body_lines.push(line);
            continue;
        }
        let trimmed = line.trim_start();
        let lower = trimmed.to_ascii_lowercase();
        if to.is_empty() && lower.starts_with("to:") {
            to = trimmed[3..].trim().to_string();
            continue;
        }
        if subject.is_empty() && lower.starts_with("subject:") {
            subject = trimmed[8..].trim().to_string();
            headers_done = true;
            continue;
        }
        if trimmed.is_empty() {
            continue;
        }
        // No recognizable headers — treat everything from here on as the body.
        headers_done = true;
        body_lines.push(line);
    }
    let body = body_lines.join("\n").trim().to_string();
    (to, subject, body)
}

fn local_compose_email_result(
    instruction: &str,
    profile: Option<&EmailConnectorProfile>,
    model: String,
) -> EmailComposeResult {
    let sender = profile
        .map(|value| value.display_name.as_str())
        .unwrap_or("Ethan");
    let subject = {
        let words: Vec<&str> = instruction.split_whitespace().take(8).collect();
        if words.is_empty() {
            "New email".to_string()
        } else {
            words.join(" ")
        }
    };
    let body = format!(
        "Hi [RECIPIENT],\n\n{instruction}\n\nBest,\n{sender}\n\n[Local fallback draft because Claude was unavailable. This was not AI-reviewed; please rewrite and review before sending.]",
        instruction = instruction,
        sender = sender
    );
    EmailComposeResult {
        to: String::new(),
        subject,
        body,
        model,
        source: "local_fallback".to_string(),
    }
}

fn compose_email_ai_blocking(
    db_path: PathBuf,
    instruction: String,
    profile: Option<EmailConnectorProfile>,
) -> Result<EmailComposeResult, String> {
    let instruction = instruction.trim().to_string();
    if instruction.is_empty() {
        return Err("Enter a prompt describing the email you want Claude to write.".to_string());
    }
    let conn = connection(&db_path)?;
    let model = email_ai_model(&conn)?;
    let Some((api_key, _)) = email_ai_api_key(&conn)? else {
        return Ok(local_compose_email_result(
            &instruction,
            profile.as_ref(),
            model,
        ));
    };
    if anthropic_key_validation_message(&api_key, "settings or environment").is_some() {
        return Ok(local_compose_email_result(
            &instruction,
            profile.as_ref(),
            model,
        ));
    }
    let prompt = compose_email_prompt(&instruction, profile.as_ref());
    match anthropic_generate(&api_key, &model, compose_email_system_prompt(), &prompt, 900) {
        ClaudeCallResult::Text(generated) => {
            let (to, subject, body) = parse_composed_email(&generated);
            Ok(EmailComposeResult {
                to,
                subject: if subject.is_empty() {
                    "Draft email".to_string()
                } else {
                    subject
                },
                body: if body.is_empty() { generated } else { body },
                model,
                source: "anthropic".to_string(),
            })
        }
        ClaudeCallResult::FellBack(_) => Ok(local_compose_email_result(
            &instruction,
            profile.as_ref(),
            model,
        )),
        ClaudeCallResult::Failed(error) => Err(error),
    }
}

fn claude_hub_system_prompt() -> &'static str {
    "You are Claude running inside Ethan's Master Agent Dashboard. Use plain language, be specific, and ground every answer in the user's prompt and any dashboard context. Do not invent facts. When details are missing, give the best useful output with neutral placeholders or next steps rather than asking the user questions."
}

fn claude_hub_mode_instruction(mode: &str) -> &'static str {
    match mode {
        "summarize" => {
            "Summarize this in plain language. Give the bottom line first, then the key details and practical next step. Avoid headings unless they make the answer easier to scan."
        }
        "rewrite" => {
            "Rewrite this so it is clearer, tighter, and more professional while preserving the meaning. Return only the improved version."
        }
        "plan" => {
            "Turn this into an action plan. Include concrete steps, owners if named, deadlines if present, and the next practical move."
        }
        "email" => {
            "Draft a ready-to-send email from Ethan. Use only supported details, do not invent recipients, dates, promises, attachments, or approvals, and return only the email body."
        }
        "risk" => {
            "Review this for risks, gaps, missing assumptions, and decisions needed. Be direct and practical, then recommend the next step."
        }
        _ => {
            "Answer directly and helpfully in plain language. If the prompt is asking for a deliverable, produce the deliverable instead of explaining how to make it."
        }
    }
}

fn claude_hub_prompt(mode: &str, prompt: &str, context: Option<&str>) -> String {
    let mut full_prompt = format!(
        "Task mode: {}\nInstruction: {}\n\nUser prompt:\n{}",
        mode,
        claude_hub_mode_instruction(mode),
        prompt.trim()
    );
    if let Some(context) = context.map(str::trim).filter(|value| !value.is_empty()) {
        full_prompt.push_str("\n\nDashboard context:\n");
        full_prompt.push_str(context);
    }
    full_prompt
}

fn generate_claude_hub_blocking(
    db_path: PathBuf,
    prompt: String,
    mode: String,
    context: Option<String>,
) -> Result<ClaudeHubResult, String> {
    let prompt = prompt.trim().to_string();
    if prompt.is_empty() {
        return Err("Enter a prompt before running a Claude AI Hub action.".to_string());
    }
    let normalized_mode = match mode.trim() {
        "summarize" | "rewrite" | "plan" | "email" | "risk" => mode.trim().to_string(),
        _ => "answer".to_string(),
    };
    let conn = connection(&db_path)?;
    let model = email_ai_model(&conn)?;
    let Some((api_key, source)) = email_ai_api_key(&conn)? else {
        return Err("Claude is not configured. Add an Anthropic API key in Settings before using AI Hub Claude buttons.".to_string());
    };
    if let Some(message) = anthropic_key_validation_message(&api_key, &source) {
        return Err(message);
    }
    let user_prompt = claude_hub_prompt(&normalized_mode, &prompt, context.as_deref());
    match anthropic_generate(
        &api_key,
        &model,
        claude_hub_system_prompt(),
        &user_prompt,
        1200,
    ) {
        ClaudeCallResult::Text(text) => Ok(ClaudeHubResult {
            mode: normalized_mode,
            text,
            model,
            source: "anthropic".to_string(),
        }),
        ClaudeCallResult::FellBack(reason) => Err(format!(
            "{reason} Check the Anthropic key, billing, and network connection, then try again."
        )),
        ClaudeCallResult::Failed(error) => Err(error),
    }
}

#[tauri::command(rename_all = "camelCase")]
fn get_openai_connection_status(state: State<AppState>) -> Result<OpenAiConnectionStatus, String> {
    let conn = connection(&state.db_path)?;
    openai_status(&conn)
}

#[tauri::command(rename_all = "camelCase")]
fn save_openai_api_key(
    api_key: String,
    model: Option<String>,
    state: State<AppState>,
) -> Result<OpenAiConnectionStatus, String> {
    let conn = connection(&state.db_path)?;
    let trimmed_key = api_key.trim();
    if !trimmed_key.is_empty() {
        save_app_setting(&conn, EMAIL_AI_API_KEY_SETTING, trimmed_key)?;
    }
    if let Some(model) = model
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
    {
        save_app_setting(
            &conn,
            EMAIL_AI_MODEL_SETTING,
            &normalize_claude_model(&model),
        )?;
    }
    openai_status(&conn)
}

#[tauri::command(rename_all = "camelCase")]
fn clear_openai_api_key(state: State<AppState>) -> Result<OpenAiConnectionStatus, String> {
    let conn = connection(&state.db_path)?;
    delete_app_setting(&conn, EMAIL_AI_API_KEY_SETTING)?;
    openai_status(&conn)
}

#[tauri::command(rename_all = "camelCase")]
async fn generate_email_ai(
    action: String,
    message: EmailMailboxMessage,
    profile: Option<EmailConnectorProfile>,
    state: State<'_, AppState>,
) -> Result<EmailAiResult, String> {
    let db_path = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        generate_email_ai_blocking(db_path, action, message, profile)
    })
    .await
    .map_err(to_string_error)?
}

#[tauri::command(rename_all = "camelCase")]
async fn compose_email_ai(
    instruction: String,
    profile: Option<EmailConnectorProfile>,
    state: State<'_, AppState>,
) -> Result<EmailComposeResult, String> {
    let db_path = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        compose_email_ai_blocking(db_path, instruction, profile)
    })
    .await
    .map_err(to_string_error)?
}

#[tauri::command(rename_all = "camelCase")]
async fn generate_claude_hub(
    prompt: String,
    mode: String,
    context: Option<String>,
    state: State<'_, AppState>,
) -> Result<ClaudeHubResult, String> {
    let db_path = state.db_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        generate_claude_hub_blocking(db_path, prompt, mode, context)
    })
    .await
    .map_err(to_string_error)?
}

#[tauri::command(rename_all = "camelCase")]
async fn sync_outlook_mailbox(
    offset: Option<i64>,
    limit: Option<i64>,
    folder_id: Option<String>,
    state: State<'_, AppState>,
) -> Result<OutlookMailboxSyncResult, String> {
    let offset = offset.unwrap_or(0).max(0);
    let limit = limit.unwrap_or(25).clamp(1, 100);
    if has_graph_token(&state.db_path) {
        let db_path = state.db_path.clone();
        let graph_folder_id = folder_id.clone();
        return tauri::async_runtime::spawn_blocking(move || {
            graph_sync_mailbox_blocking(db_path, offset, limit, graph_folder_id)
        })
        .await
        .map_err(|error| error.to_string())?;
    }
    let folder_id = folder_id.unwrap_or_default();
    let script = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$offset = [int]$env:OUTLOOK_SYNC_OFFSET
$limit = [int]$env:OUTLOOK_SYNC_LIMIT
$folderId = [string]$env:OUTLOOK_FOLDER_ID

function Clean-Text($value) {
  if ($null -eq $value) { return '' }
  return ([string]$value -replace '\s+', ' ').Trim()
}

function Get-SmtpAddress($mail) {
  try { return [string]$mail.SenderEmailAddress } catch { return '' }
}

function Get-Importance($value) {
  try {
    if ([int]$value -eq 2) { return 'high' }
    if ([int]$value -eq 0) { return 'low' }
  } catch {}
  return 'normal'
}

function Get-Profile($namespace) {
  $displayName = ''
  $email = ''
  try { $displayName = [string]$namespace.CurrentUser.Name } catch {}
  try {
    $exchangeUser = $namespace.CurrentUser.AddressEntry.GetExchangeUser()
    if ($null -ne $exchangeUser) { $email = [string]$exchangeUser.PrimarySmtpAddress }
  } catch {}
  if ([string]::IsNullOrWhiteSpace($email)) {
    try { $email = [string]$namespace.CurrentUser.Address } catch {}
  }
  return [pscustomobject]@{
    displayName = $displayName
    email = $email
    lastVerifiedAt = (Get-Date).ToUniversalTime().ToString('o')
  }
}

function Folder-Kind($folder) {
  $name = ''
  try { $name = ([string]$folder.Name).ToLowerInvariant() } catch {}
  if ($name -eq 'inbox') { return 'inbox' }
  if ($name -eq 'sent items') { return 'sent' }
  if ($name -eq 'drafts') { return 'drafts' }
  if ($name -eq 'deleted items') { return 'deleted' }
  if ($name -eq 'archive') { return 'archive' }
  return 'folder'
}

function Folder-Path($folder) {
  try { return [string]$folder.FolderPath } catch {}
  try { return [string]$folder.Name } catch {}
  return ''
}

function Folder-Record($folder, $selectedFolderId) {
  $id = ''
  $total = 0
  $unread = 0
  try { $id = [string]$folder.EntryID } catch {}
  if ($id -eq $selectedFolderId) {
    try { $total = [int]$folder.Items.Count } catch {}
  }
  try { $unread = [int]$folder.UnReadItemCount } catch {}
  return [pscustomobject]@{
    id = $id
    name = [string]$folder.Name
    path = Folder-Path $folder
    totalCount = $total
    unreadCount = $unread
    kind = Folder-Kind $folder
  }
}

function Get-FolderList($namespace, $selectedFolderId) {
  $folders = @()
  $seen = New-Object 'System.Collections.Generic.HashSet[string]'
  foreach ($id in @(6,5,16,3,23)) {
    try {
      $folder = $namespace.GetDefaultFolder($id)
      if ($null -ne $folder -and $seen.Add([string]$folder.EntryID)) {
        $folders += Folder-Record $folder $selectedFolderId
      }
    } catch {}
  }
  return @($folders)
}

function Find-Folder($namespace, $id) {
  if (-not [string]::IsNullOrWhiteSpace($id)) {
    try { return $namespace.GetFolderFromID($id) } catch {}
  }
  return $namespace.GetDefaultFolder(6)
}

$outlook = New-Object -ComObject Outlook.Application
$namespace = $outlook.GetNamespace('MAPI')
$folder = Find-Folder $namespace $folderId
$selectedFolderId = [string]$folder.EntryID
$items = $folder.Items
try { $items.Sort('[ReceivedTime]', $true) } catch { try { $items.Sort('[CreationTime]', $true) } catch {} }
$total = [int]$items.Count
$messages = @()
$visited = 0
$mailSeen = 0
$visitLimit = [Math]::Max($offset + ($limit * 5), $offset + $limit + 100)
$mail = $null
try { $mail = $items.GetFirst() } catch { $mail = $null }

while ($null -ne $mail -and $messages.Count -lt $limit -and $visited -lt $visitLimit) {
  try {
    if ($null -ne $mail -and $mail.Class -eq 43) {
      if ($mailSeen -ge $offset) {
        $receivedAt = (Get-Date).ToUniversalTime().ToString('o')
        try { $receivedAt = $mail.ReceivedTime.ToUniversalTime().ToString('o') } catch {}
        $snippet = ''
        try {
          $snippet = Clean-Text $mail.Body
          if ($snippet.Length -gt 160) { $snippet = $snippet.Substring(0, 160) }
        } catch {}
        if ([string]::IsNullOrWhiteSpace($snippet)) { $snippet = '(no preview)' }
        $hasAttach = $false
        try { $hasAttach = ([int]$mail.Attachments.Count -gt 0) } catch {}
        $messages += [pscustomobject]@{
          id = [string]$mail.EntryID
          subject = Clean-Text $mail.Subject
          from = Clean-Text $mail.SenderName
          fromEmail = Get-SmtpAddress $mail
          to = @()
          preview = $snippet
          receivedAt = $receivedAt
          isRead = (-not [bool]$mail.UnRead)
          hasAttachments = $hasAttach
          categories = @()
          importance = Get-Importance $mail.Importance
          body = $null
          attachments = $null
          folderId = $selectedFolderId
          webLink = $null
        }
      }
      $mailSeen += 1
    }
  } catch {}
  $visited += 1
  try { $mail = $items.GetNext() } catch { $mail = $null }
}

[pscustomobject]@{
  profile = Get-Profile $namespace
  folders = @(Get-FolderList $namespace $selectedFolderId)
  folderId = $selectedFolderId
  folderName = [string]$folder.Name
  messages = @($messages)
  totalCount = $total
  offset = $offset
  limit = $limit
  source = 'outlook_desktop'
} | ConvertTo-Json -Depth 6 -Compress
"#;

    let stdout = run_powershell_async(
        script,
        vec![
            ("OUTLOOK_SYNC_OFFSET".to_string(), offset.to_string()),
            ("OUTLOOK_SYNC_LIMIT".to_string(), limit.to_string()),
            ("OUTLOOK_FOLDER_ID".to_string(), folder_id),
        ],
        Duration::from_secs(25),
    )
    .await?;
    serde_json::from_str(&stdout).map_err(to_string_error)
}

#[tauri::command(rename_all = "camelCase")]
async fn create_outlook_draft(
    draft: EmailDraft,
    state: State<'_, AppState>,
) -> Result<OutlookDraftResult, String> {
    if draft.to.trim().is_empty() {
        return Err("Recipient is required before creating an Outlook draft.".to_string());
    }
    if !draft.confirmed_by_user {
        return Err("Confirm the draft before creating it in Outlook.".to_string());
    }
    if has_graph_token(&state.db_path) {
        let db_path = state.db_path.clone();
        return tauri::async_runtime::spawn_blocking(move || {
            graph_create_draft_blocking(db_path, draft)
        })
        .await
        .map_err(|error| error.to_string())?;
    }
    let draft_json = serde_json::to_string(&draft).map_err(to_string_error)?;
    let script = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$payload = $env:OUTLOOK_DRAFT_JSON | ConvertFrom-Json
$outlook = New-Object -ComObject Outlook.Application
$namespace = $outlook.GetNamespace('MAPI')

if (-not [string]::IsNullOrWhiteSpace($payload.sourceMessageId)) {
  $source = $namespace.GetItemFromID([string]$payload.sourceMessageId)
  $draft = $source.Reply()
  $draft.Body = ([string]$payload.body) + "`r`n`r`n" + $draft.Body
} else {
  $draft = $outlook.CreateItem(0)
  $draft.To = [string]$payload.to
  $draft.Subject = [string]$payload.subject
  $draft.Body = [string]$payload.body
}

$draft.Save()
try { $draft.Display() } catch {}
[pscustomobject]@{
  draftId = [string]$draft.EntryID
  subject = [string]$draft.Subject
  webLink = $null
  result = ('Saved Outlook draft: ' + [string]$draft.Subject)
} | ConvertTo-Json -Depth 4 -Compress
"#;
    let stdout = run_powershell_async(
        script,
        vec![("OUTLOOK_DRAFT_JSON".to_string(), draft_json)],
        Duration::from_secs(45),
    )
    .await?;
    serde_json::from_str(&stdout).map_err(to_string_error)
}

#[tauri::command(rename_all = "camelCase")]
async fn send_outlook_draft(
    draft: EmailDraft,
    state: State<'_, AppState>,
) -> Result<OutlookDraftResult, String> {
    if draft.to.trim().is_empty() {
        return Err("Recipient is required before sending through Outlook.".to_string());
    }
    if !draft.confirmed_by_user {
        return Err("Confirm the draft before sending through Outlook.".to_string());
    }
    if has_graph_token(&state.db_path) {
        let db_path = state.db_path.clone();
        return tauri::async_runtime::spawn_blocking(move || {
            graph_send_draft_blocking(db_path, draft)
        })
        .await
        .map_err(|error| error.to_string())?;
    }
    let draft_json = serde_json::to_string(&draft).map_err(to_string_error)?;
    let script = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$payload = $env:OUTLOOK_DRAFT_JSON | ConvertFrom-Json
$outlook = New-Object -ComObject Outlook.Application
$namespace = $outlook.GetNamespace('MAPI')

if (-not [string]::IsNullOrWhiteSpace($payload.sourceMessageId)) {
  $source = $namespace.GetItemFromID([string]$payload.sourceMessageId)
  $mail = $source.Reply()
  $mail.Body = ([string]$payload.body) + "`r`n`r`n" + $mail.Body
} else {
  $mail = $outlook.CreateItem(0)
  $mail.To = [string]$payload.to
  $mail.Subject = [string]$payload.subject
  $mail.Body = [string]$payload.body
}

$subject = [string]$mail.Subject
$mail.Send()
[pscustomobject]@{
  draftId = $null
  subject = $subject
  webLink = $null
  result = ('Sent Outlook email: ' + $subject)
} | ConvertTo-Json -Depth 4 -Compress
"#;
    let stdout = run_powershell_async(
        script,
        vec![("OUTLOOK_DRAFT_JSON".to_string(), draft_json)],
        Duration::from_secs(45),
    )
    .await?;
    serde_json::from_str(&stdout).map_err(to_string_error)
}

#[tauri::command(rename_all = "camelCase")]
async fn fetch_outlook_message_details(
    message_id: String,
    state: State<'_, AppState>,
) -> Result<OutlookMessageDetailsResult, String> {
    if has_graph_token(&state.db_path) {
        let db_path = state.db_path.clone();
        return tauri::async_runtime::spawn_blocking(move || {
            graph_fetch_message_details_blocking(db_path, message_id)
        })
        .await
        .map_err(|error| error.to_string())?;
    }
    let script = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$messageId = [string]$env:OUTLOOK_MESSAGE_ID

function Clean-Text($value) {
  if ($null -eq $value) { return '' }
  return ([string]$value -replace '\s+', ' ').Trim()
}

function Get-SmtpAddress($mail) {
  try {
    if ($mail.SenderEmailType -eq 'EX' -and $null -ne $mail.Sender) {
      $exchangeUser = $mail.Sender.GetExchangeUser()
      if ($null -ne $exchangeUser -and -not [string]::IsNullOrWhiteSpace($exchangeUser.PrimarySmtpAddress)) {
        return [string]$exchangeUser.PrimarySmtpAddress
      }
    }
  } catch {}
  try { return [string]$mail.SenderEmailAddress } catch { return '' }
}

function Get-Importance($value) {
  try {
    if ([int]$value -eq 2) { return 'high' }
    if ([int]$value -eq 0) { return 'low' }
  } catch {}
  return 'normal'
}

$outlook = New-Object -ComObject Outlook.Application
$namespace = $outlook.GetNamespace('MAPI')
$mail = $namespace.GetItemFromID($messageId)
$body = ''
try { $body = [string]$mail.Body } catch {}
$preview = Clean-Text $body
if ($preview.Length -gt 360) { $preview = $preview.Substring(0, 360) }
$categories = @()
try {
  if (-not [string]::IsNullOrWhiteSpace($mail.Categories)) {
    $categories = @($mail.Categories -split '\s*,\s*' | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
  }
} catch {}
$toList = @()
try {
  if (-not [string]::IsNullOrWhiteSpace($mail.To)) {
    $toList = @($mail.To -split '\s*;\s*' | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
  }
} catch {}
$attachments = @()
try {
  for ($i = 1; $i -le $mail.Attachments.Count; $i++) {
    $attachment = $mail.Attachments.Item($i)
    $attachments += [pscustomobject]@{
      id = [string]$i
      name = [string]$attachment.FileName
      size = [int64]$attachment.Size
      contentType = $null
    }
  }
} catch {}
$receivedAt = (Get-Date).ToUniversalTime().ToString('o')
try { $receivedAt = $mail.ReceivedTime.ToUniversalTime().ToString('o') } catch {}
$folderId = $null
try { $folderId = [string]$mail.Parent.EntryID } catch {}
$message = [pscustomobject]@{
  id = [string]$mail.EntryID
  subject = Clean-Text $mail.Subject
  from = Clean-Text $mail.SenderName
  fromEmail = Get-SmtpAddress $mail
  to = @($toList)
  preview = $preview
  receivedAt = $receivedAt
  isRead = (-not [bool]$mail.UnRead)
  hasAttachments = ([int]$mail.Attachments.Count -gt 0)
  categories = @($categories)
  importance = Get-Importance $mail.Importance
  body = $body
  attachments = @($attachments)
  folderId = $folderId
  webLink = $null
}
[pscustomobject]@{
  message = $message
  attachments = @($attachments)
  body = $body
} | ConvertTo-Json -Depth 6 -Compress
"#;
    let stdout = run_powershell_async(
        script,
        vec![("OUTLOOK_MESSAGE_ID".to_string(), message_id)],
        Duration::from_secs(45),
    )
    .await?;
    serde_json::from_str(&stdout).map_err(to_string_error)
}

#[tauri::command(rename_all = "camelCase")]
async fn run_outlook_message_action(
    request: OutlookMessageActionRequest,
    state: State<'_, AppState>,
) -> Result<OutlookMessageActionResult, String> {
    if matches!(request.action.as_str(), "delete" | "archive" | "move")
        && request.confirmed != Some(true)
    {
        return Err("Confirm this Outlook action before applying it.".to_string());
    }
    if has_graph_token(&state.db_path) && request.action != "open" {
        let db_path = state.db_path.clone();
        return tauri::async_runtime::spawn_blocking(move || {
            graph_message_action_blocking(db_path, request)
        })
        .await
        .map_err(|error| error.to_string())?;
    }
    let request_json = serde_json::to_string(&request).map_err(to_string_error)?;
    let script = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$request = $env:OUTLOOK_ACTION_JSON | ConvertFrom-Json
$outlook = New-Object -ComObject Outlook.Application
$namespace = $outlook.GetNamespace('MAPI')
$mail = $namespace.GetItemFromID([string]$request.messageId)
$removed = $false
$isRead = $null
$categories = $null
$result = ''

function Category-Array($item) {
  try {
    if (-not [string]::IsNullOrWhiteSpace($item.Categories)) {
      return @($item.Categories -split '\s*,\s*' | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
    }
  } catch {}
  return @()
}

function Find-Archive($namespace) {
  try { return $namespace.GetDefaultFolder(35) } catch {}
  try {
    $root = $namespace.DefaultStore.GetRootFolder()
    foreach ($folder in $root.Folders) {
      if ([string]$folder.Name -eq 'Archive') { return $folder }
    }
  } catch {}
  throw 'Archive folder was not found.'
}

switch ([string]$request.action) {
  'mark_read' {
    $mail.UnRead = $false
    $mail.Save()
    $isRead = $true
    $result = 'Marked Outlook message as read.'
  }
  'mark_unread' {
    $mail.UnRead = $true
    $mail.Save()
    $isRead = $false
    $result = 'Marked Outlook message as unread.'
  }
  'archive' {
    $target = Find-Archive $namespace
    $mail.Move($target) | Out-Null
    $removed = $true
    $result = 'Archived Outlook message.'
  }
  'delete' {
    $mail.Delete()
    $removed = $true
    $result = 'Deleted Outlook message.'
  }
  'move' {
    if ([string]::IsNullOrWhiteSpace($request.targetFolderId)) { throw 'Choose a target folder before moving.' }
    $target = $namespace.GetFolderFromID([string]$request.targetFolderId)
    $mail.Move($target) | Out-Null
    $removed = $true
    $result = 'Moved Outlook message.'
  }
  'add_category' {
    if ([string]::IsNullOrWhiteSpace($request.category)) { throw 'Enter a category before applying it.' }
    $current = @(Category-Array $mail)
    if ($current -notcontains [string]$request.category) { $current += [string]$request.category }
    $mail.Categories = ($current -join ', ')
    $mail.Save()
    $categories = @(Category-Array $mail)
    $result = 'Added Outlook category.'
  }
  'clear_categories' {
    $mail.Categories = ''
    $mail.Save()
    $categories = @()
    $result = 'Cleared Outlook categories.'
  }
  'open' {
    $mail.Display()
    $result = 'Opened Outlook message.'
  }
  default {
    throw ('Unsupported Outlook action: ' + [string]$request.action)
  }
}

[pscustomobject]@{
  messageId = [string]$request.messageId
  action = [string]$request.action
  result = $result
  removedFromCurrentView = $removed
  isRead = $isRead
  categories = $categories
} | ConvertTo-Json -Depth 5 -Compress
"#;
    let stdout = run_powershell_async(
        script,
        vec![("OUTLOOK_ACTION_JSON".to_string(), request_json)],
        Duration::from_secs(45),
    )
    .await?;
    serde_json::from_str(&stdout).map_err(to_string_error)
}

async fn run_powershell_async(
    script: &'static str,
    envs: Vec<(String, String)>,
    timeout: Duration,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || run_powershell(script, &envs, timeout))
        .await
        .map_err(|error| error.to_string())?
}

fn run_powershell(
    script: &str,
    envs: &[(String, String)],
    timeout: Duration,
) -> Result<String, String> {
    let mut command = Command::new("powershell.exe");
    command
        .arg("-NoLogo")
        .arg("-NoProfile")
        .arg("-NonInteractive")
        .arg("-Sta")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-Command")
        .arg(script)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for (key, value) in envs {
        command.env(key, value);
    }
    let mut child = command.spawn().map_err(|error| error.to_string())?;
    let started_at = Instant::now();
    loop {
        if child
            .try_wait()
            .map_err(|error| error.to_string())?
            .is_some()
        {
            break;
        }
        if started_at.elapsed() >= timeout {
            let _ = child.kill();
            let output = child
                .wait_with_output()
                .map_err(|error| error.to_string())?;
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if stderr.is_empty() {
                format!(
                    "Outlook command timed out after {} seconds. Try again, or restart Outlook if it is busy.",
                    timeout.as_secs()
                )
            } else {
                format!(
                    "Outlook command timed out after {} seconds: {}",
                    timeout.as_secs(),
                    stderr
                )
            });
        }
        thread::sleep(Duration::from_millis(100));
    }
    let output = child
        .wait_with_output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        return Err(if stderr.is_empty() { stdout } else { stderr });
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn execute_confirmed_rename(
    conn: &Connection,
    action_log_id: i64,
    target_id: Option<String>,
    proposed_json: &serde_json::Value,
) -> Result<(), String> {
    let settings = get_safety_settings(conn)?;
    let file_id = target_id
        .ok_or_else(|| "Pending action did not include a target file.".to_string())?
        .parse::<i64>()
        .map_err(|error| error.to_string())?;
    let proposed_path = proposed_json["proposedPath"]
        .as_str()
        .ok_or_else(|| "Rename proposal did not include proposed path.".to_string())?;
    let proposed_name = proposed_json["proposedFilename"]
        .as_str()
        .ok_or_else(|| "Rename proposal did not include proposed filename.".to_string())?;
    let file = get_file(conn, file_id)?;

    if Path::new(proposed_path).exists() {
        mark_action_failed(
            conn,
            action_log_id,
            "Proposed file path already exists; refusing to overwrite.",
        )?;
        return Err("Proposed file path already exists. No file was renamed.".to_string());
    }

    backup_file_if_enabled(conn, &settings, &file.current_path)?;
    fs::rename(&file.current_path, proposed_path).map_err(|error| error.to_string())?;
    conn.execute(
        "UPDATE files SET current_name = ?2, current_path = ?3, indexed_at = ?4 WHERE id = ?1",
        params![file_id, proposed_name, proposed_path, now()],
    )
    .map_err(to_string_error)?;
    conn.execute(
        "DELETE FROM file_tags WHERE file_id = ?1 AND tag_type = 'system' AND tag LIKE 'SuggestedRename:%'",
        params![file_id],
    )
    .map_err(to_string_error)?;
    conn.execute(
        "INSERT INTO rename_history (file_id, old_name, new_name, old_path, new_path, reason, confirmed_by_user, renamed_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7)",
        params![
            file_id,
            file.current_name,
            proposed_name,
            file.current_path,
            proposed_path,
            "User confirmed rename proposal.",
            now()
        ],
    )
    .map_err(to_string_error)?;
    conn.execute(
        "UPDATE action_log SET confirmation_status = 'confirmed', result = ?2 WHERE id = ?1",
        params![
            action_log_id,
            "File renamed after explicit confirmation and backup policy check."
        ],
    )
    .map_err(to_string_error)?;
    Ok(())
}

fn execute_confirmed_archive(
    conn: &Connection,
    action_log_id: i64,
    target_id: Option<String>,
    proposed_json: &serde_json::Value,
) -> Result<(), String> {
    let settings = get_safety_settings(conn)?;
    let file_id = target_id
        .ok_or_else(|| "Pending action did not include a target file.".to_string())?
        .parse::<i64>()
        .map_err(|error| error.to_string())?;
    let proposed_path = proposed_json["proposedPath"]
        .as_str()
        .ok_or_else(|| "Archive proposal did not include proposed path.".to_string())?;
    let file = get_file(conn, file_id)?;
    let proposed_pathbuf = PathBuf::from(proposed_path);

    if proposed_pathbuf.exists() {
        mark_action_failed(
            conn,
            action_log_id,
            "Archive path already exists; refusing to overwrite.",
        )?;
        return Err("Archive path already exists. No file was moved.".to_string());
    }

    if let Some(parent) = proposed_pathbuf.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    backup_file_if_enabled(conn, &settings, &file.current_path)?;
    fs::rename(&file.current_path, &proposed_pathbuf).map_err(|error| error.to_string())?;
    conn.execute(
        "UPDATE files SET current_path = ?2, indexed_at = ?3, status = 'archived' WHERE id = ?1",
        params![file_id, proposed_path, now()],
    )
    .map_err(to_string_error)?;
    conn.execute(
        "UPDATE action_log SET confirmation_status = 'confirmed', result = ?2 WHERE id = ?1",
        params![
            action_log_id,
            "File archived after explicit confirmation and backup policy check."
        ],
    )
    .map_err(to_string_error)?;
    Ok(())
}

fn execute_confirmed_standard_file(
    conn: &Connection,
    action_log_id: i64,
    proposed_json: &serde_json::Value,
) -> Result<(), String> {
    let proposed_path = proposed_json["proposedPath"]
        .as_str()
        .ok_or_else(|| "Standard file proposal did not include proposed path.".to_string())?;
    let template_kind = proposed_json["templateKind"].as_str().unwrap_or("notes");
    let path = PathBuf::from(proposed_path);
    if path.exists() {
        mark_action_failed(
            conn,
            action_log_id,
            "Proposed standard file already exists; refusing to overwrite.",
        )?;
        return Err(
            "Proposed standard file already exists. Increase the version before creating it."
                .to_string(),
        );
    }
    if !matches!(extension(&path).as_str(), ".md" | ".txt" | ".csv") {
        return Err(
            "Safe file creation currently supports .md, .txt, and .csv starters.".to_string(),
        );
    }
    if let Some(parent) = path.parent() {
        if !parent.is_dir() {
            return Err(
                "Target folder does not exist. Create or index the folder first.".to_string(),
            );
        }
    }
    fs::write(
        &path,
        standard_file_template(template_kind, &extension(&path)),
    )
    .map_err(|error| error.to_string())?;
    index_single_file(conn, &path)?;
    conn.execute(
        "UPDATE action_log SET confirmation_status = 'confirmed', result = ?2 WHERE id = ?1",
        params![
            action_log_id,
            "Standard file created after explicit confirmation."
        ],
    )
    .map_err(to_string_error)?;
    Ok(())
}

fn backup_file_if_enabled(
    _conn: &Connection,
    settings: &SafetySettings,
    source_path: &str,
) -> Result<(), String> {
    if !settings.backup_before_mutation {
        return Ok(());
    }
    let source = PathBuf::from(source_path);
    if !source.is_file() {
        return Ok(());
    }
    let backup_root = settings
        .backup_folder
        .as_ref()
        .map(PathBuf::from)
        .or_else(|| {
            source
                .parent()
                .map(|parent| parent.join(".master-agent-backups"))
        })
        .unwrap_or_else(|| PathBuf::from("backups"));
    fs::create_dir_all(&backup_root).map_err(|error| error.to_string())?;
    let file_name = source
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("file");
    let stamp = Utc::now().format("%Y%m%dT%H%M%SZ").to_string();
    let backup_path = backup_root.join(format!("{}_{}", stamp, file_name));
    fs::copy(&source, backup_path).map_err(|error| error.to_string())?;
    Ok(())
}

fn mark_action_failed(conn: &Connection, action_log_id: i64, error: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE action_log SET confirmation_status = 'failed', error = ?2 WHERE id = ?1",
        params![action_log_id, error],
    )
    .map_err(to_string_error)?;
    Ok(())
}

fn standard_filename_from_draft(draft: &StandardFileDraft) -> String {
    let version = normalize_version_token(&draft.version);
    let extension = if draft.extension.starts_with('.') {
        draft.extension.clone()
    } else {
        format!(".{}", draft.extension)
    };
    format!(
        "{}_{}_{}_{}_{}_{}_{}{}",
        draft.date,
        draft.department,
        sanitize_token(&draft.workstream),
        sanitize_token(&draft.project),
        sanitize_token(&draft.document_type),
        version,
        draft.status,
        extension.to_lowercase()
    )
}

fn normalize_version_token(value: &str) -> String {
    let digits: String = value
        .chars()
        .filter(|character| character.is_ascii_digit())
        .collect();
    if digits.is_empty() {
        "V01".to_string()
    } else {
        format!("V{:0>2}", digits)
    }
}

fn standard_file_template(template_kind: &str, extension: &str) -> String {
    if extension == ".csv" || template_kind == "tracker" {
        return "Date,Department,Workstream,Project,Status,Owner,Notes\n".to_string();
    }
    match template_kind {
        "memo" => "# Memo\n\n## Purpose\n\n## Background\n\n## Decision / Recommendation\n\n## Next Steps\n",
        "blank" => "",
        _ => "# Notes\n\n## Context\n\n## Key Points\n\n## Follow Ups\n",
    }
    .to_string()
}

fn ensure_database(db_path: &Path) -> Result<(), String> {
    if let Some(parent) = db_path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let conn = connection(db_path)?;
    conn.execute_batch(
        r#"
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS files (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          original_name TEXT NOT NULL,
          current_name TEXT NOT NULL,
          original_path TEXT NOT NULL,
          current_path TEXT NOT NULL UNIQUE,
          extension TEXT NOT NULL,
          file_type TEXT NOT NULL,
          size INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          modified_at TEXT NOT NULL,
          indexed_at TEXT NOT NULL,
          content_hash TEXT,
          status TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS file_metadata (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          file_id INTEGER NOT NULL UNIQUE,
          extracted_title TEXT,
          extracted_author TEXT,
          extracted_text_summary TEXT,
          extracted_text TEXT,
          extraction_status TEXT NOT NULL,
          extraction_error TEXT,
          FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS departments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          code TEXT NOT NULL UNIQUE,
          description TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS file_departments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          file_id INTEGER NOT NULL,
          department_id INTEGER NOT NULL,
          relationship_type TEXT NOT NULL,
          confidence REAL NOT NULL,
          confirmed_by_user INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE,
          FOREIGN KEY(department_id) REFERENCES departments(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS file_tags (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          file_id INTEGER NOT NULL,
          tag TEXT NOT NULL,
          tag_type TEXT NOT NULL,
          confidence REAL NOT NULL,
          confirmed_by_user INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS agents (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          type TEXT NOT NULL,
          description TEXT NOT NULL,
          status TEXT NOT NULL,
          capabilities TEXT NOT NULL,
          created_at TEXT NOT NULL,
          last_active_at TEXT
        );

        CREATE TABLE IF NOT EXISTS agent_tasks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          requesting_agent_id TEXT,
          assigned_agent_id TEXT,
          user_command TEXT NOT NULL,
          parsed_intent TEXT NOT NULL,
          status TEXT NOT NULL,
          result TEXT,
          created_at TEXT NOT NULL,
          completed_at TEXT
        );

        CREATE TABLE IF NOT EXISTS action_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp TEXT NOT NULL,
          requesting_agent TEXT NOT NULL,
          acting_agent TEXT NOT NULL,
          user_command TEXT,
          parsed_intent TEXT,
          action_type TEXT NOT NULL,
          target_type TEXT,
          target_id TEXT,
          previous_value TEXT,
          proposed_value TEXT,
          confirmation_status TEXT NOT NULL,
          result TEXT,
          error TEXT
        );

        CREATE TABLE IF NOT EXISTS rename_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          file_id INTEGER NOT NULL,
          old_name TEXT NOT NULL,
          new_name TEXT NOT NULL,
          old_path TEXT NOT NULL,
          new_path TEXT NOT NULL,
          reason TEXT NOT NULL,
          confirmed_by_user INTEGER NOT NULL,
          renamed_at TEXT NOT NULL,
          FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS version_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          file_id INTEGER NOT NULL,
          version TEXT NOT NULL,
          related_file_id INTEGER,
          reason TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS user_confirmations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          action_log_id INTEGER NOT NULL,
          prompt TEXT NOT NULL,
          user_response TEXT,
          created_at TEXT NOT NULL,
          resolved_at TEXT,
          FOREIGN KEY(action_log_id) REFERENCES action_log(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS indexed_folders (
          path TEXT PRIMARY KEY,
          status TEXT NOT NULL,
          indexed_at TEXT NOT NULL,
          last_event_at TEXT
        );

        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tasks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          notes TEXT,
          status TEXT NOT NULL DEFAULT 'open',
          priority TEXT NOT NULL DEFAULT 'normal',
          due_date TEXT,
          source TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          completed_at TEXT
        );

        CREATE TABLE IF NOT EXISTS notes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          body TEXT NOT NULL DEFAULT '',
          pinned INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS launch_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          kind TEXT NOT NULL,
          label TEXT NOT NULL,
          target TEXT NOT NULL,
          launched_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_files_current_name ON files(current_name);
        CREATE INDEX IF NOT EXISTS idx_files_modified ON files(modified_at);
        CREATE INDEX IF NOT EXISTS idx_action_log_timestamp ON action_log(timestamp);
        CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
        CREATE INDEX IF NOT EXISTS idx_launch_history_time ON launch_history(launched_at);
        "#,
    )
    .map_err(to_string_error)?;
    seed_departments(&conn)?;
    seed_agents(&conn)?;
    seed_safety_settings(&conn)?;
    Ok(())
}

fn connection(db_path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(db_path).map_err(to_string_error)?;
    conn.execute_batch("PRAGMA foreign_keys = ON;")
        .map_err(to_string_error)?;
    Ok(conn)
}

fn seed_departments(conn: &Connection) -> Result<(), String> {
    for (name, code, description) in DEPARTMENTS {
        conn.execute(
            "INSERT INTO departments (name, code, description) VALUES (?1, ?2, ?3)
             ON CONFLICT(code) DO UPDATE SET name = excluded.name, description = excluded.description",
            params![name, code, description],
        )
        .map_err(to_string_error)?;
    }
    Ok(())
}

fn seed_agents(conn: &Connection) -> Result<(), String> {
    for agent in agent_definitions() {
        let capabilities =
            serde_json::to_string(&agent.supported_intents).map_err(to_string_error)?;
        conn.execute(
            "INSERT INTO agents (id, name, type, description, status, capabilities, created_at, last_active_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, type = excluded.type, description = excluded.description, status = excluded.status, capabilities = excluded.capabilities",
            params![
                agent.id,
                agent.name,
                agent.agent_type,
                agent.description,
                agent.status,
                capabilities,
                now(),
                agent.last_active_at
            ],
        )
        .map_err(to_string_error)?;
    }
    Ok(())
}

fn default_safety_settings() -> SafetySettings {
    SafetySettings {
        safety_mode: "balanced".to_string(),
        read_only_indexing: true,
        require_confirmation_for_all_mutations: true,
        backup_before_mutation: true,
        backup_folder: None,
        bulk_actions_dry_run_only: true,
        delete_disabled: true,
        archive_instead_of_delete: true,
        max_file_size_mb: 100,
        old_file_review_days: 180,
        allowed_extensions: [
            ".pdf", ".docx", ".pptx", ".xlsx", ".csv", ".txt", ".md", ".png", ".jpg", ".jpeg",
            ".gif", ".webp",
        ]
        .into_iter()
        .map(|value| value.to_string())
        .collect(),
        excluded_path_fragments: [
            "node_modules",
            ".git",
            "AppData",
            "cache",
            "tmp",
            "temp",
            "$RECYCLE.BIN",
        ]
        .into_iter()
        .map(|value| value.to_string())
        .collect(),
        naming_standard_enforced: true,
        versioning_standard_enforced: true,
    }
}

fn seed_safety_settings(conn: &Connection) -> Result<(), String> {
    let existing: Option<String> = conn
        .query_row(
            "SELECT value FROM app_settings WHERE key = 'safety_settings'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(to_string_error)?;
    if existing.is_none() {
        save_safety_settings(conn, &default_safety_settings())?;
    }
    Ok(())
}

fn get_safety_settings(conn: &Connection) -> Result<SafetySettings, String> {
    let value: Option<String> = conn
        .query_row(
            "SELECT value FROM app_settings WHERE key = 'safety_settings'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(to_string_error)?;
    match value {
        Some(value) => serde_json::from_str(&value).map_err(to_string_error),
        None => Ok(default_safety_settings()),
    }
}

fn save_safety_settings(conn: &Connection, settings: &SafetySettings) -> Result<(), String> {
    let value = serde_json::to_string(settings).map_err(to_string_error)?;
    conn.execute(
        "INSERT INTO app_settings (key, value, updated_at) VALUES ('safety_settings', ?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        params![value, now()],
    )
    .map_err(to_string_error)?;
    Ok(())
}

fn get_app_setting(conn: &Connection, key: &str) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT value FROM app_settings WHERE key = ?1",
        params![key],
        |row| row.get(0),
    )
    .optional()
    .map_err(to_string_error)
}

fn save_app_setting(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO app_settings (key, value, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        params![key, value, now()],
    )
    .map_err(to_string_error)?;
    Ok(())
}

fn delete_app_setting(conn: &Connection, key: &str) -> Result<(), String> {
    conn.execute("DELETE FROM app_settings WHERE key = ?1", params![key])
        .map_err(to_string_error)?;
    Ok(())
}

fn index_folder_path(db_path: &Path, folder: &Path) -> Result<usize, String> {
    let conn = connection(db_path)?;
    let safety_settings = get_safety_settings(&conn)?;
    conn.execute(
        "INSERT INTO indexed_folders (path, status, indexed_at, last_event_at) VALUES (?1, 'active', ?2, ?2)
         ON CONFLICT(path) DO UPDATE SET status = 'active', indexed_at = excluded.indexed_at",
        params![folder.to_string_lossy(), now()],
    )
    .map_err(to_string_error)?;

    let mut count = 0usize;
    for entry in WalkDir::new(folder)
        .follow_links(false)
        .into_iter()
        .filter_map(Result::ok)
    {
        if entry.file_type().is_file()
            && should_index_path(entry.path(), &safety_settings)?
            && index_single_file(&conn, entry.path()).is_ok()
        {
            count += 1;
        }
    }
    Ok(count)
}

fn index_single_path_db(db_path: &Path, path: &Path) -> Result<(), String> {
    let conn = connection(db_path)?;
    let safety_settings = get_safety_settings(&conn)?;
    if path.is_file() && should_index_path(path, &safety_settings)? {
        index_single_file(&conn, path)?;
    }
    Ok(())
}

fn index_single_file(conn: &Connection, path: &Path) -> Result<i64, String> {
    let metadata = fs::metadata(path).map_err(|error| error.to_string())?;
    let current_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "File did not have a readable name.".to_string())?
        .to_string();
    let current_path = path.to_string_lossy().to_string();
    let extension = extension(path);
    let file_type = file_type_from_extension(&extension);
    let created_at =
        system_time_to_rfc3339(metadata.created().unwrap_or_else(|_| SystemTime::now()));
    let modified_at =
        system_time_to_rfc3339(metadata.modified().unwrap_or_else(|_| SystemTime::now()));
    let size = metadata.len() as i64;
    let content_hash = hash_file(path).ok();
    let extraction = extract_text(path, &extension);
    let classification = classify_file(&current_name, extraction.text.as_deref().unwrap_or(""));
    let suggested_name = suggest_file_name(
        &current_name,
        &extension,
        &modified_at,
        classification.primary_department.as_deref(),
    );

    let existing_id = conn
        .query_row(
            "SELECT id FROM files WHERE current_path = ?1",
            params![current_path],
            |row| row.get::<_, i64>(0),
        )
        .optional()
        .map_err(to_string_error)?;

    let file_id = if let Some(id) = existing_id {
        conn.execute(
            "UPDATE files SET current_name = ?2, extension = ?3, file_type = ?4, size = ?5, modified_at = ?6, indexed_at = ?7, content_hash = ?8, status = 'active' WHERE id = ?1",
            params![id, current_name, extension, file_type, size, modified_at, now(), content_hash],
        )
        .map_err(to_string_error)?;
        id
    } else {
        conn.execute(
            "INSERT INTO files (original_name, current_name, original_path, current_path, extension, file_type, size, created_at, modified_at, indexed_at, content_hash, status)
             VALUES (?1, ?1, ?2, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'active')",
            params![
                current_name,
                current_path,
                extension,
                file_type,
                size,
                created_at,
                modified_at,
                now(),
                content_hash
            ],
        )
        .map_err(to_string_error)?;
        conn.last_insert_rowid()
    };

    upsert_metadata(conn, file_id, &extraction)?;
    upsert_department_suggestions(conn, file_id, &classification)?;
    upsert_tags(conn, file_id, &classification, &suggested_name)?;
    record_version_history(conn, file_id, &current_name)?;
    Ok(file_id)
}

fn upsert_metadata(
    conn: &Connection,
    file_id: i64,
    extraction: &ExtractionResult,
) -> Result<(), String> {
    let summary = extraction.text.as_ref().map(|text| truncate(text, 700));
    conn.execute(
        "INSERT INTO file_metadata (file_id, extracted_text_summary, extracted_text, extraction_status, extraction_error)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(file_id) DO UPDATE SET extracted_text_summary = excluded.extracted_text_summary, extracted_text = excluded.extracted_text, extraction_status = excluded.extraction_status, extraction_error = excluded.extraction_error",
        params![file_id, summary, extraction.text, extraction.status, extraction.error],
    )
    .map_err(to_string_error)?;
    Ok(())
}

fn upsert_department_suggestions(
    conn: &Connection,
    file_id: i64,
    classification: &Classification,
) -> Result<(), String> {
    conn.execute(
        "DELETE FROM file_departments WHERE file_id = ?1 AND confirmed_by_user = 0",
        params![file_id],
    )
    .map_err(to_string_error)?;
    let mut inserted_departments = HashSet::new();
    if let Some(primary) = &classification.primary_department {
        insert_file_department(conn, file_id, primary, "primary", classification.confidence)?;
        inserted_departments.insert(primary.clone());
    }
    for department in &classification.secondary_departments {
        if inserted_departments.insert(department.clone()) {
            insert_file_department(conn, file_id, department, "secondary", 0.58)?;
        }
    }
    if classification.is_ai_tagged
        && classification.primary_department.as_deref() != Some("AI")
        && inserted_departments.insert("AI".to_string())
    {
        insert_file_department(conn, file_id, "AI", "secondary", 0.82)?;
    }
    Ok(())
}

fn insert_file_department(
    conn: &Connection,
    file_id: i64,
    code: &str,
    relationship_type: &str,
    confidence: f64,
) -> Result<(), String> {
    let department_id: i64 = conn
        .query_row(
            "SELECT id FROM departments WHERE code = ?1",
            params![code],
            |row| row.get(0),
        )
        .map_err(to_string_error)?;
    conn.execute(
        "INSERT INTO file_departments (file_id, department_id, relationship_type, confidence, confirmed_by_user, created_at)
         VALUES (?1, ?2, ?3, ?4, 0, ?5)",
        params![file_id, department_id, relationship_type, confidence, now()],
    )
    .map_err(to_string_error)?;
    Ok(())
}

fn upsert_tags(
    conn: &Connection,
    file_id: i64,
    classification: &Classification,
    suggested_name: &str,
) -> Result<(), String> {
    conn.execute(
        "DELETE FROM file_tags WHERE file_id = ?1 AND confirmed_by_user = 0",
        params![file_id],
    )
    .map_err(to_string_error)?;
    for tag in &classification.tags {
        conn.execute(
            "INSERT INTO file_tags (file_id, tag, tag_type, confidence, confirmed_by_user, created_at)
             VALUES (?1, ?2, ?3, ?4, 0, ?5)",
            params![file_id, tag.tag, tag.tag_type, tag.confidence, now()],
        )
        .map_err(to_string_error)?;
    }
    if classification.is_cross_functional {
        conn.execute(
            "INSERT INTO file_tags (file_id, tag, tag_type, confidence, confirmed_by_user, created_at)
             VALUES (?1, 'CrossFunctional', 'system', 0.7, 0, ?2)",
            params![file_id, now()],
        )
        .map_err(to_string_error)?;
    }
    conn.execute(
        "INSERT INTO file_tags (file_id, tag, tag_type, confidence, confirmed_by_user, created_at)
         VALUES (?1, ?2, 'system', 0.72, 0, ?3)",
        params![file_id, format!("SuggestedRename:{suggested_name}"), now()],
    )
    .map_err(to_string_error)?;
    Ok(())
}

fn record_version_history(conn: &Connection, file_id: i64, filename: &str) -> Result<(), String> {
    if let Some(version) = extract_version(filename) {
        conn.execute(
            "INSERT INTO version_history (file_id, version, reason, created_at)
             SELECT ?1, ?2, 'Detected during indexing.', ?3
             WHERE NOT EXISTS (SELECT 1 FROM version_history WHERE file_id = ?1 AND version = ?2)",
            params![file_id, version, now()],
        )
        .map_err(to_string_error)?;
    }
    Ok(())
}

fn load_files(conn: &Connection, limit: Option<usize>) -> Result<Vec<FileRecord>, String> {
    let sql = if let Some(limit) = limit {
        format!(
            "SELECT id, original_name, current_name, original_path, current_path, extension, file_type, size, created_at, modified_at, indexed_at, content_hash, status
             FROM files WHERE status = 'active' ORDER BY indexed_at DESC, modified_at DESC LIMIT {limit}"
        )
    } else {
        "SELECT id, original_name, current_name, original_path, current_path, extension, file_type, size, created_at, modified_at, indexed_at, content_hash, status
         FROM files WHERE status = 'active' ORDER BY modified_at DESC"
            .to_string()
    };
    let mut statement = conn.prepare(&sql).map_err(to_string_error)?;
    let bases = statement
        .query_map([], |row| {
            Ok(FileBase {
                id: row.get(0)?,
                original_name: row.get(1)?,
                current_name: row.get(2)?,
                original_path: row.get(3)?,
                current_path: row.get(4)?,
                extension: row.get(5)?,
                file_type: row.get(6)?,
                size: row.get(7)?,
                created_at: row.get(8)?,
                modified_at: row.get(9)?,
                indexed_at: row.get(10)?,
                content_hash: row.get(11)?,
                status: row.get(12)?,
            })
        })
        .map_err(to_string_error)?;

    let mut files = Vec::new();
    for base in bases {
        files.push(hydrate_file(conn, base.map_err(to_string_error)?)?);
    }
    Ok(files)
}

fn get_file(conn: &Connection, file_id: i64) -> Result<FileRecord, String> {
    let base = conn
        .query_row(
            "SELECT id, original_name, current_name, original_path, current_path, extension, file_type, size, created_at, modified_at, indexed_at, content_hash, status FROM files WHERE id = ?1",
            params![file_id],
            |row| {
                Ok(FileBase {
                    id: row.get(0)?,
                    original_name: row.get(1)?,
                    current_name: row.get(2)?,
                    original_path: row.get(3)?,
                    current_path: row.get(4)?,
                    extension: row.get(5)?,
                    file_type: row.get(6)?,
                    size: row.get(7)?,
                    created_at: row.get(8)?,
                    modified_at: row.get(9)?,
                    indexed_at: row.get(10)?,
                    content_hash: row.get(11)?,
                    status: row.get(12)?,
                })
            },
        )
        .map_err(to_string_error)?;
    hydrate_file(conn, base)
}

fn hydrate_file(conn: &Connection, base: FileBase) -> Result<FileRecord, String> {
    let department_suggestions = load_file_departments(conn, base.id)?;
    let all_tags = load_file_tags(conn, base.id)?;
    let detected_department = department_suggestions
        .iter()
        .find(|department| department.relationship_type == "primary")
        .map(|department| department.department_code.clone());
    let department_confidence = department_suggestions
        .iter()
        .find(|department| department.relationship_type == "primary")
        .map(|department| department.confidence);
    let suggested_rename = all_tags
        .iter()
        .find(|tag| tag.tag.starts_with("SuggestedRename:"))
        .map(|tag| tag.tag.trim_start_matches("SuggestedRename:").to_string());
    let tags: Vec<FileTag> = all_tags
        .into_iter()
        .filter(|tag| !tag.tag.starts_with("SuggestedRename:"))
        .collect();
    let is_ai_tagged = tags.iter().any(|tag| tag.tag.eq_ignore_ascii_case("AI"))
        || department_suggestions
            .iter()
            .any(|department| department.department_code == "AI");
    let is_cross_functional = department_suggestions.len() > 1
        || (detected_department.as_deref() != Some("AI") && is_ai_tagged);

    Ok(FileRecord {
        suggested_next_version: Some(suggest_next_version(&base.current_name, conn, base.id)?),
        needs_rename_review: needs_rename_review(&base.current_name),
        needs_version_review: extract_version(&base.current_name).is_none(),
        original_name: base.original_name,
        current_name: base.current_name,
        original_path: base.original_path,
        current_path: base.current_path,
        extension: base.extension,
        file_type: base.file_type,
        size: base.size,
        created_at: base.created_at,
        modified_at: base.modified_at,
        indexed_at: base.indexed_at,
        content_hash: base.content_hash,
        status: base.status,
        id: base.id,
        detected_department,
        department_confidence,
        tags,
        department_suggestions,
        suggested_rename,
        is_cross_functional,
        is_ai_tagged,
    })
}

fn load_file_departments(
    conn: &Connection,
    file_id: i64,
) -> Result<Vec<FileDepartmentSuggestion>, String> {
    let mut statement = conn
        .prepare(
            "SELECT d.code, fd.relationship_type, fd.confidence, fd.confirmed_by_user
             FROM file_departments fd
             JOIN departments d ON d.id = fd.department_id
             WHERE fd.file_id = ?1
             ORDER BY CASE fd.relationship_type WHEN 'primary' THEN 0 ELSE 1 END, fd.confidence DESC",
        )
        .map_err(to_string_error)?;
    let rows = statement
        .query_map(params![file_id], |row| {
            Ok(FileDepartmentSuggestion {
                department_code: row.get(0)?,
                relationship_type: row.get(1)?,
                confidence: row.get(2)?,
                confirmed_by_user: row.get::<_, i64>(3)? == 1,
            })
        })
        .map_err(to_string_error)?;

    let mut suggestions = Vec::new();
    for row in rows {
        suggestions.push(row.map_err(to_string_error)?);
    }
    Ok(suggestions)
}

fn load_file_tags(conn: &Connection, file_id: i64) -> Result<Vec<FileTag>, String> {
    let mut statement = conn
        .prepare(
            "SELECT tag, tag_type, confidence, confirmed_by_user
             FROM file_tags WHERE file_id = ?1 ORDER BY confidence DESC, tag ASC",
        )
        .map_err(to_string_error)?;
    let rows = statement
        .query_map(params![file_id], |row| {
            Ok(FileTag {
                tag: row.get(0)?,
                tag_type: row.get(1)?,
                confidence: row.get(2)?,
                confirmed_by_user: row.get::<_, i64>(3)? == 1,
            })
        })
        .map_err(to_string_error)?;

    let mut tags = Vec::new();
    for row in rows {
        let tag = row.map_err(to_string_error)?;
        tags.push(tag);
    }
    Ok(tags)
}

fn filter_files_for_query(
    conn: &Connection,
    files: Vec<FileRecord>,
    query: &str,
) -> Result<Vec<FileRecord>, String> {
    let lower = query.to_lowercase();
    let department = detect_department_query(&lower);
    let ai_only = contains_any(
        &lower,
        &[
            " ai",
            "ai ",
            "artificial intelligence",
            "agent",
            "automation",
            "llm",
            "claude",
            "kodex",
        ],
    );
    let latest_only = contains_any(&lower, &["latest", "newest", "most recent", "recent"]);
    let rename_review = contains_any(
        &lower,
        &[
            "poorly named",
            "bad name",
            "bad names",
            "not named correctly",
            "better name",
        ],
    );
    let version_review = contains_any(
        &lower,
        &["versioning", "missing version", "next version", "version"],
    );
    let cross_functional = contains_any(
        &lower,
        &[
            "cross-functional",
            "cross functional",
            "overlap",
            "both",
            "between",
        ],
    );
    let duplicate_only = contains_any(&lower, &["duplicate", "duplicates", "same file"]);
    let old_file_review = contains_any(
        &lower,
        &[
            "old", "unused", "stale", "clean", "cleanup", "archive", "delete",
        ],
    );
    let file_type = detect_file_type_query(&lower);
    let terms = searchable_terms(&lower);
    let safety_settings = get_safety_settings(conn)?;
    let duplicate_ids: HashSet<i64> = if duplicate_only {
        duplicate_ids(&files)
    } else {
        HashSet::new()
    };

    let mut filtered: Vec<FileRecord> = Vec::new();
    for file in files {
        if let Some(department) = &department {
            let matches_department = file.detected_department.as_deref() == Some(department)
                || file
                    .department_suggestions
                    .iter()
                    .any(|suggestion| suggestion.department_code == *department);
            if !matches_department {
                continue;
            }
        }
        if ai_only && !file.is_ai_tagged {
            continue;
        }
        if rename_review && !file.needs_rename_review {
            continue;
        }
        if version_review && !file.needs_version_review {
            continue;
        }
        if cross_functional && !file.is_cross_functional {
            continue;
        }
        if duplicate_only && !duplicate_ids.contains(&file.id) {
            continue;
        }
        if old_file_review && !is_old_file_candidate(&file, &safety_settings) {
            continue;
        }
        if let Some(file_type) = &file_type {
            if &file.file_type != file_type {
                continue;
            }
        }
        if !terms.is_empty() && !file_matches_terms(conn, &file, &terms)? {
            continue;
        }
        filtered.push(file);
    }

    if latest_only {
        filtered.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
        filtered.truncate(20);
    }

    Ok(filtered)
}

fn file_matches_terms(
    conn: &Connection,
    file: &FileRecord,
    terms: &[String],
) -> Result<bool, String> {
    let extracted_text: Option<String> = conn
        .query_row(
            "SELECT extracted_text FROM file_metadata WHERE file_id = ?1",
            params![file.id],
            |row| row.get(0),
        )
        .optional()
        .map_err(to_string_error)?
        .flatten();
    let haystack = format!(
        "{} {} {} {} {}",
        file.current_name,
        file.current_path,
        file.detected_department.clone().unwrap_or_default(),
        file.tags
            .iter()
            .map(|tag| tag.tag.clone())
            .collect::<Vec<_>>()
            .join(" "),
        extracted_text.unwrap_or_default()
    )
    .to_lowercase();
    Ok(terms.iter().any(|term| haystack.contains(term)))
}

fn load_activity(conn: &Connection, limit: Option<usize>) -> Result<Vec<ActivityLogEntry>, String> {
    let sql = if let Some(limit) = limit {
        format!(
            "SELECT id, timestamp, requesting_agent, acting_agent, user_command, parsed_intent, action_type, target_type, target_id, previous_value, proposed_value, confirmation_status, result, error
             FROM action_log ORDER BY timestamp DESC LIMIT {limit}"
        )
    } else {
        "SELECT id, timestamp, requesting_agent, acting_agent, user_command, parsed_intent, action_type, target_type, target_id, previous_value, proposed_value, confirmation_status, result, error
         FROM action_log ORDER BY timestamp DESC"
            .to_string()
    };
    let mut statement = conn.prepare(&sql).map_err(to_string_error)?;
    let rows = statement
        .query_map([], |row| {
            Ok(ActivityLogEntry {
                id: row.get(0)?,
                timestamp: row.get(1)?,
                requesting_agent: row.get(2)?,
                acting_agent: row.get(3)?,
                user_command: row.get(4)?,
                parsed_intent: row.get(5)?,
                action_type: row.get(6)?,
                target_type: row.get(7)?,
                target_id: row.get(8)?,
                previous_value: row.get(9)?,
                proposed_value: row.get(10)?,
                confirmation_status: row.get(11)?,
                result: row.get(12)?,
                error: row.get(13)?,
                department: None,
                file_path: None,
            })
        })
        .map_err(to_string_error)?;
    let mut entries = Vec::new();
    for row in rows {
        entries.push(row.map_err(to_string_error)?);
    }
    Ok(entries)
}

fn load_departments(conn: &Connection) -> Result<Vec<Department>, String> {
    let mut statement = conn
        .prepare(
            "SELECT d.id, d.name, d.code, d.description,
              COUNT(DISTINCT CASE WHEN fd.relationship_type = 'primary' THEN fd.file_id END) AS file_count,
              COUNT(DISTINCT CASE WHEN ft.tag = 'AI' THEN ft.file_id END) AS ai_count
             FROM departments d
             LEFT JOIN file_departments fd ON fd.department_id = d.id
             LEFT JOIN file_tags ft ON ft.file_id = fd.file_id
             GROUP BY d.id, d.name, d.code, d.description
             ORDER BY d.id",
        )
        .map_err(to_string_error)?;
    let rows = statement
        .query_map([], |row| {
            Ok(Department {
                id: row.get(0)?,
                name: row.get(1)?,
                code: row.get(2)?,
                description: row.get(3)?,
                file_count: row.get(4)?,
                ai_tagged_count: row.get(5)?,
            })
        })
        .map_err(to_string_error)?;
    let mut departments = Vec::new();
    for row in rows {
        departments.push(row.map_err(to_string_error)?);
    }
    Ok(departments)
}

fn watched_folders(conn: &Connection) -> Result<Vec<String>, String> {
    let mut statement = conn
        .prepare("SELECT path FROM indexed_folders WHERE status = 'active' ORDER BY path")
        .map_err(to_string_error)?;
    let rows = statement
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(to_string_error)?;
    let mut folders = Vec::new();
    for row in rows {
        folders.push(row.map_err(to_string_error)?);
    }
    Ok(folders)
}

fn suggested_actions(files: &[FileRecord], settings: &SafetySettings) -> Vec<SuggestedAction> {
    files
        .iter()
        .filter(|file| {
            file.needs_rename_review
                || file.needs_version_review
                || file.is_cross_functional
                || is_old_file_candidate(file, settings)
        })
        .take(20)
        .map(|file| {
            let (title, action_type, confidence) = if file.needs_rename_review {
                ("Rename review", "rename", 0.76)
            } else if file.needs_version_review {
                ("Version review", "version", 0.68)
            } else if is_old_file_candidate(file, settings) {
                ("Old-file cleanup review", "cleanup", 0.62)
            } else {
                (
                    "Cross-functional review",
                    "cross_functional",
                    file.department_confidence.unwrap_or(0.64),
                )
            };
            SuggestedAction {
                id: format!("{}-{action_type}", file.id),
                title: title.to_string(),
                description: file.current_name.clone(),
                action_type: action_type.to_string(),
                confidence,
                file_id: Some(file.id),
            }
        })
        .collect()
}

fn is_old_file_candidate(file: &FileRecord, settings: &SafetySettings) -> bool {
    if file.status != "active" {
        return false;
    }
    let modified = DateTime::parse_from_rfc3339(&file.modified_at)
        .map(|date| date.with_timezone(&Utc))
        .unwrap_or_else(|_| Utc::now());
    let age_days = (Utc::now() - modified).num_days();
    age_days >= settings.old_file_review_days
}

fn propose_rename_internal(
    conn: &Connection,
    file_id: i64,
    command: Option<&str>,
) -> Result<ConfirmationRequest, String> {
    let file = get_file(conn, file_id)?;
    let proposed_filename = file.suggested_rename.clone().unwrap_or_else(|| {
        suggest_file_name(
            &file.current_name,
            &file.extension,
            &file.modified_at,
            file.detected_department.as_deref(),
        )
    });
    let current_path = PathBuf::from(&file.current_path);
    let proposed_path = current_path
        .parent()
        .map(|parent| parent.join(&proposed_filename))
        .unwrap_or_else(|| PathBuf::from(&proposed_filename))
        .to_string_lossy()
        .to_string();
    let reason = "Suggested using the required YYYY-MM-DD_Department_Workstream_Project_DocumentType_Version_Status convention.";
    let proposed_value = json!({
        "fileId": file_id,
        "proposedFilename": proposed_filename,
        "proposedPath": proposed_path
    })
    .to_string();
    let previous_value = json!({
        "currentFilename": file.current_name,
        "currentPath": file.current_path,
        "currentDepartment": file.detected_department
    })
    .to_string();

    log_action(
        conn,
        "Master Agent",
        "File Finder and Organizer Agent",
        command,
        Some("propose_rename"),
        "rename_file",
        Some("file"),
        Some(&file_id.to_string()),
        Some(&previous_value),
        Some(&proposed_value),
        "pending",
        Some("Rename proposal is waiting for user confirmation."),
        None,
    )?;
    let action_log_id = conn.last_insert_rowid();
    conn.execute(
        "INSERT INTO user_confirmations (action_log_id, prompt, user_response, created_at)
         VALUES (?1, ?2, NULL, ?3)",
        params![
            action_log_id,
            "Confirm file rename before changing the filesystem.",
            now()
        ],
    )
    .map_err(to_string_error)?;

    Ok(ConfirmationRequest {
        action_log_id,
        prompt: "Confirm file rename".to_string(),
        current_filename: Some(file.current_name),
        proposed_filename: Some(proposed_filename),
        current_path: Some(file.current_path),
        proposed_path: Some(proposed_path),
        current_department: file.detected_department.clone(),
        proposed_department: file.detected_department,
        reason: reason.to_string(),
        confidence: file.department_confidence.unwrap_or(0.65),
        impacted_related_files: Vec::new(),
    })
}

#[allow(clippy::too_many_arguments)]
fn log_action(
    conn: &Connection,
    requesting_agent: &str,
    acting_agent: &str,
    user_command: Option<&str>,
    parsed_intent: Option<&str>,
    action_type: &str,
    target_type: Option<&str>,
    target_id: Option<&str>,
    previous_value: Option<&str>,
    proposed_value: Option<&str>,
    confirmation_status: &str,
    result: Option<&str>,
    error: Option<&str>,
) -> Result<(), String> {
    conn.execute(
        "INSERT INTO action_log (timestamp, requesting_agent, acting_agent, user_command, parsed_intent, action_type, target_type, target_id, previous_value, proposed_value, confirmation_status, result, error)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        params![
            now(),
            requesting_agent,
            acting_agent,
            user_command,
            parsed_intent,
            action_type,
            target_type,
            target_id,
            previous_value,
            proposed_value,
            confirmation_status,
            result,
            error
        ],
    )
    .map_err(to_string_error)?;
    Ok(())
}

fn start_saved_watchers(state: &State<AppState>) -> Result<(), String> {
    let conn = connection(&state.db_path)?;
    let folders = watched_folders(&conn)?;
    drop(conn);
    for folder in folders {
        if Path::new(&folder).is_dir() {
            let _ = start_watcher(state, &folder);
        }
    }
    Ok(())
}

fn start_watcher(state: &State<AppState>, folder: &str) -> Result<(), String> {
    let mut watchers = state
        .watchers
        .lock()
        .map_err(|_| "Could not lock watcher registry.".to_string())?;
    if watchers.contains_key(folder) {
        return Ok(());
    }

    let db_path = state.db_path.clone();
    let folder_key = folder.to_string();
    let event_folder_key = folder.to_string();
    let mut watcher = recommended_watcher(move |result: notify::Result<Event>| {
        if let Ok(event) = result {
            handle_watch_event(&db_path, &event_folder_key, event);
        }
    })
    .map_err(|error| error.to_string())?;

    watcher
        .watch(Path::new(folder), RecursiveMode::Recursive)
        .map_err(|error| error.to_string())?;
    watchers.insert(folder_key, watcher);
    Ok(())
}

fn handle_watch_event(db_path: &Path, folder: &str, event: Event) {
    if let Ok(conn) = connection(db_path) {
        let _ = conn.execute(
            "UPDATE indexed_folders SET last_event_at = ?2 WHERE path = ?1",
            params![folder, now()],
        );
    }

    for path in event.paths {
        match event.kind {
            EventKind::Remove(_) => {
                let _ = mark_file_deleted(db_path, &path);
            }
            _ => {
                if path.is_file() {
                    let _ = index_single_path_db(db_path, &path);
                }
            }
        }
    }
}

fn mark_file_deleted(db_path: &Path, path: &Path) -> Result<(), String> {
    let conn = connection(db_path)?;
    conn.execute(
        "UPDATE files SET status = 'deleted', indexed_at = ?2 WHERE current_path = ?1",
        params![path.to_string_lossy(), now()],
    )
    .map_err(to_string_error)?;
    Ok(())
}

fn classify_file(filename: &str, text: &str) -> Classification {
    let haystack = format!("{filename} {text}").to_lowercase();
    let mut scores = [
        (
            "USMedicalAffairs",
            keyword_score(
                &haystack,
                &[
                    "medical affairs",
                    "us medical",
                    "msl",
                    "field medical",
                    "vizz",
                    "launch",
                    "scientific exchange",
                    "hcp",
                ],
            ),
        ),
        (
            "USPV",
            keyword_score(
                &haystack,
                &[
                    "uspv",
                    "us pv",
                    "us pharmacovigilance",
                    "ae intake",
                    "adverse event",
                    "case intake",
                    "safety intake",
                    "us safety",
                ],
            ),
        ),
        (
            "GlobalPV",
            keyword_score(
                &haystack,
                &[
                    "globalpv",
                    "global pv",
                    "global pharmacovigilance",
                    "global safety",
                    "pv expansion",
                    "pharmacovigilance expansion",
                    "aggregate safety",
                    "signal detection",
                ],
            ),
        ),
        (
            "AI",
            keyword_score(
                &haystack,
                &[
                    " ai",
                    "ai ",
                    "artificial intelligence",
                    "agent",
                    "automation",
                    "llm",
                    "machine learning",
                    "prompt",
                    "claude",
                    "kodex",
                    "codex",
                    "workflow automation",
                ],
            ),
        ),
    ];
    scores.sort_by_key(|score| std::cmp::Reverse(score.1));
    let strongest = scores[0];
    let primary_department = if strongest.1 > 0 {
        Some(strongest.0.to_string())
    } else {
        None
    };
    let confidence = if strongest.1 > 0 {
        (0.48 + strongest.1 as f64 * 0.12).min(0.95)
    } else {
        0.15
    };
    let secondary_departments: Vec<String> = scores
        .iter()
        .skip(1)
        .filter(|(_, score)| *score > 0 && *score as f64 >= (strongest.1 as f64 * 0.45).max(1.0))
        .map(|(department, _)| (*department).to_string())
        .collect();
    let is_ai_tagged = scores
        .iter()
        .any(|(department, score)| *department == "AI" && *score > 0);
    let is_cross_functional = !secondary_departments.is_empty()
        || (primary_department.as_deref() != Some("AI") && is_ai_tagged);
    let mut tags = workstream_tags(&haystack);
    if is_ai_tagged && !tags.iter().any(|tag| tag.tag == "AI") {
        tags.push(FileTag {
            tag: "AI".to_string(),
            tag_type: "ai".to_string(),
            confidence: 0.86,
            confirmed_by_user: false,
        });
    }

    Classification {
        primary_department,
        confidence,
        secondary_departments,
        tags,
        is_cross_functional,
        is_ai_tagged,
    }
}

fn workstream_tags(haystack: &str) -> Vec<FileTag> {
    let rules = [
        ("VIZZ", &["vizz"][..]),
        (
            "AEIntake",
            &["ae intake", "adverse event", "case intake", "safety intake"][..],
        ),
        (
            "MSLTraining",
            &["msl training", "msl", "field medical training"][..],
        ),
        ("Expansion", &["expansion", "scale", "rollout"][..]),
        (
            "AgentWorkflow",
            &["agent workflow", "master agent", "sub-agent", "agent"][..],
        ),
        (
            "ProcessImprovement",
            &["process improvement", "continuous improvement"][..],
        ),
        ("SOP", &["sop", "standard operating procedure"][..]),
        ("Safety", &["safety", "pharmacovigilance", " pv"][..]),
        ("Launch", &["launch"][..]),
        ("Training", &["training"][..]),
        ("Compliance", &["compliance", "audit", "inspection"][..]),
    ];
    rules
        .iter()
        .filter(|(_, keywords)| keywords.iter().any(|keyword| haystack.contains(keyword)))
        .map(|(tag, _)| FileTag {
            tag: (*tag).to_string(),
            tag_type: "workstream".to_string(),
            confidence: 0.76,
            confirmed_by_user: false,
        })
        .collect()
}

fn keyword_score(haystack: &str, keywords: &[&str]) -> i32 {
    keywords
        .iter()
        .map(|keyword| haystack.matches(keyword).count() as i32)
        .sum()
}

fn suggest_file_name(
    filename: &str,
    extension: &str,
    modified_at: &str,
    department: Option<&str>,
) -> String {
    let classification = classify_file(filename, "");
    let department = department
        .or(classification.primary_department.as_deref())
        .unwrap_or("AI");
    let fallback_date = Utc::now().date_naive().to_string();
    let date = modified_at.get(0..10).unwrap_or(&fallback_date);
    let workstream = detect_workstream(filename);
    let project = infer_project(filename, &workstream);
    let document_type = infer_document_type(filename, extension);
    let version = extract_version(filename).unwrap_or_else(|| "V01".to_string());
    let status = infer_status(filename);
    format!(
        "{}_{}_{}_{}_{}_{}_{}{}",
        date,
        department,
        sanitize_token(&workstream),
        sanitize_token(&project),
        sanitize_token(&document_type),
        version,
        status,
        extension
    )
}

fn detect_workstream(text: &str) -> String {
    let lower = text.to_lowercase();
    let rules = [
        ("VIZZ", &["vizz"][..]),
        (
            "AEIntake",
            &["ae intake", "adverse event", "case intake"][..],
        ),
        ("MSLTraining", &["msl training", "msl"][..]),
        ("Expansion", &["expansion", "rollout"][..]),
        (
            "AgentWorkflow",
            &["agent workflow", "master agent", "agent"][..],
        ),
        ("ProcessImprovement", &["process improvement"][..]),
        ("SOP", &["sop", "standard operating procedure"][..]),
        ("Safety", &["safety", "pharmacovigilance", "pv"][..]),
        ("Launch", &["launch"][..]),
        ("Training", &["training"][..]),
        ("Compliance", &["compliance", "audit"][..]),
    ];
    rules
        .iter()
        .find(|(_, keywords)| keywords.iter().any(|keyword| lower.contains(keyword)))
        .map(|(workstream, _)| (*workstream).to_string())
        .unwrap_or_else(|| "General".to_string())
}

fn infer_document_type(filename: &str, extension: &str) -> String {
    let lower = filename.to_lowercase();
    let rules = [
        ("Deck", &["deck", "slides", "presentation", "ppt"][..]),
        ("SOP", &["sop", "standard operating procedure"][..]),
        ("ProcessGuide", &["process guide", "guide", "playbook"][..]),
        ("Spec", &["spec", "requirements", "architecture"][..]),
        ("Notes", &["notes", "meeting notes"][..]),
        ("Summary", &["summary", "recap"][..]),
        ("Report", &["report", "analysis"][..]),
        ("Tracker", &["tracker", "log", "spreadsheet"][..]),
        ("Template", &["template"][..]),
        ("Workflow", &["workflow", "process map"][..]),
        ("Brief", &["brief", "one pager"][..]),
    ];
    if let Some((doc_type, _)) = rules
        .iter()
        .find(|(_, keywords)| keywords.iter().any(|keyword| lower.contains(keyword)))
    {
        return (*doc_type).to_string();
    }
    match extension {
        ".ppt" | ".pptx" => "Deck",
        ".doc" | ".docx" => "Memo",
        ".pdf" => "Report",
        ".xlsx" | ".xls" | ".csv" => "Tracker",
        ".md" | ".txt" => "Notes",
        _ => "Brief",
    }
    .to_string()
}

fn infer_project(filename: &str, workstream: &str) -> String {
    let without_ext = filename.split('.').next().unwrap_or(filename);
    let cleaned = without_ext
        .replace(workstream, "")
        .replace("final", "")
        .replace("draft", "")
        .replace("review", "");
    let words: Vec<&str> = cleaned
        .split(|character: char| !character.is_ascii_alphanumeric())
        .filter(|word| {
            !word.is_empty()
                && ![
                    "USPV",
                    "GlobalPV",
                    "USMedicalAffairs",
                    "AI",
                    "V01",
                    "V02",
                    "V03",
                ]
                .contains(word)
        })
        .take(3)
        .collect();
    if words.is_empty() {
        "General".to_string()
    } else {
        words.join(" ")
    }
}

fn infer_status(filename: &str) -> &'static str {
    let lower = filename.to_lowercase();
    if lower.contains("archive") {
        "Archived"
    } else if lower.contains("final") {
        "Final"
    } else if lower.contains("review") {
        "Review"
    } else {
        "Draft"
    }
}

fn needs_rename_review(filename: &str) -> bool {
    let pattern = Regex::new(
        r"^20\d{2}-\d{2}-\d{2}_(USMedicalAffairs|USPV|GlobalPV|AI)_[A-Za-z0-9]+(?:_[A-Za-z0-9]+)?_[A-Za-z0-9]+_V\d{2}_(Draft|Review|Final|Archived)\.[A-Za-z0-9]+$",
    )
    .unwrap();
    if pattern.is_match(filename) {
        return false;
    }
    let lower = filename.to_lowercase();
    [
        "final final",
        "copy",
        "new document",
        "untitled",
        "draft1",
        "version2",
        "scan",
    ]
    .iter()
    .any(|fragment| lower.contains(fragment))
        || extract_version(filename).is_none()
}

fn extract_version(filename: &str) -> Option<String> {
    let regex = Regex::new(r"(?i)(?:^|[_\-\s])V(\d{1,2})(?:[_\-\s.]|$)").unwrap();
    regex
        .captures(filename)
        .and_then(|captures| captures.get(1))
        .map(|match_| format!("V{:0>2}", match_.as_str()))
}

fn suggest_next_version(filename: &str, conn: &Connection, file_id: i64) -> Result<String, String> {
    let stem = normalize_version_stem(filename);
    let mut statement = conn
        .prepare("SELECT current_name FROM files WHERE id != ?1 AND status = 'active'")
        .map_err(to_string_error)?;
    let rows = statement
        .query_map(params![file_id], |row| row.get::<_, String>(0))
        .map_err(to_string_error)?;
    let mut versions = Vec::new();
    for row in rows {
        let candidate = row.map_err(to_string_error)?;
        if normalize_version_stem(&candidate) == stem {
            if let Some(version) = extract_version(&candidate) {
                if let Ok(value) = version.trim_start_matches('V').parse::<i32>() {
                    versions.push(value);
                }
            }
        }
    }
    if versions.is_empty() {
        return Ok(extract_version(filename).unwrap_or_else(|| "V01".to_string()));
    }
    let next = versions.into_iter().max().unwrap_or(0) + 1;
    Ok(format!("V{next:02}"))
}

fn normalize_version_stem(filename: &str) -> String {
    let version_regex = Regex::new(r"(?i)(?:^|[_\-\s])v\d{1,2}(?:$|[_\-\s.])").unwrap();
    version_regex
        .replace_all(&filename.to_lowercase(), "_")
        .replace("draft", "")
        .replace("review", "")
        .replace("final", "")
        .replace("archived", "")
        .chars()
        .filter(|character| character.is_ascii_alphanumeric())
        .collect()
}

fn sanitize_token(value: &str) -> String {
    let mut result = String::new();
    for part in value
        .split(|character: char| !character.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
    {
        let mut chars = part.chars();
        if let Some(first) = chars.next() {
            result.push(first.to_ascii_uppercase());
            result.push_str(chars.as_str());
        }
    }
    if result.is_empty() {
        "General".to_string()
    } else {
        result
    }
}

fn extract_text(path: &Path, extension: &str) -> ExtractionResult {
    match extension {
        ".txt" | ".md" | ".csv" => match fs::read_to_string(path) {
            Ok(text) => ExtractionResult {
                text: Some(truncate(&text, 500_000)),
                status: "complete".to_string(),
                error: None,
            },
            Err(error) => ExtractionResult {
                text: None,
                status: "failed".to_string(),
                error: Some(error.to_string()),
            },
        },
        ".docx" => extract_office_xml(path, &["word/document.xml"]),
        ".pptx" => extract_pptx(path),
        ".xlsx" => extract_xlsx(path),
        ".pdf" => ExtractionResult {
            text: None,
            status: "metadata_only".to_string(),
            error: None,
        },
        _ => ExtractionResult {
            text: None,
            status: "metadata_only".to_string(),
            error: None,
        },
    }
}

fn extract_pptx(path: &Path) -> ExtractionResult {
    match open_zip(path) {
        Ok(mut archive) => {
            let mut text = String::new();
            for index in 0..archive.len() {
                if let Ok(mut file) = archive.by_index(index) {
                    let name = file.name().to_string();
                    if name.starts_with("ppt/slides/slide") && name.ends_with(".xml") {
                        let mut xml = String::new();
                        if file.read_to_string(&mut xml).is_ok() {
                            text.push_str(&strip_xml(&xml));
                            text.push('\n');
                        }
                    }
                }
            }
            ExtractionResult {
                text: if text.trim().is_empty() {
                    None
                } else {
                    Some(truncate(&text, 500_000))
                },
                status: "partial".to_string(),
                error: None,
            }
        }
        Err(error) => ExtractionResult {
            text: None,
            status: "failed".to_string(),
            error: Some(error),
        },
    }
}

fn extract_xlsx(path: &Path) -> ExtractionResult {
    match open_zip(path) {
        Ok(mut archive) => {
            let mut text = String::new();
            for name in ["xl/sharedStrings.xml", "xl/workbook.xml"] {
                if let Ok(mut file) = archive.by_name(name) {
                    let mut xml = String::new();
                    if file.read_to_string(&mut xml).is_ok() {
                        text.push_str(&strip_xml(&xml));
                        text.push('\n');
                    }
                }
            }
            ExtractionResult {
                text: if text.trim().is_empty() {
                    None
                } else {
                    Some(truncate(&text, 500_000))
                },
                status: "partial".to_string(),
                error: None,
            }
        }
        Err(error) => ExtractionResult {
            text: None,
            status: "failed".to_string(),
            error: Some(error),
        },
    }
}

fn extract_office_xml(path: &Path, entry_names: &[&str]) -> ExtractionResult {
    match open_zip(path) {
        Ok(mut archive) => {
            let mut text = String::new();
            for entry_name in entry_names {
                if let Ok(mut file) = archive.by_name(entry_name) {
                    let mut xml = String::new();
                    if file.read_to_string(&mut xml).is_ok() {
                        text.push_str(&strip_xml(&xml));
                    }
                }
            }
            ExtractionResult {
                text: if text.trim().is_empty() {
                    None
                } else {
                    Some(truncate(&text, 500_000))
                },
                status: "partial".to_string(),
                error: None,
            }
        }
        Err(error) => ExtractionResult {
            text: None,
            status: "failed".to_string(),
            error: Some(error),
        },
    }
}

fn open_zip(path: &Path) -> Result<ZipArchive<File>, String> {
    let file = File::open(path).map_err(|error| error.to_string())?;
    ZipArchive::new(file).map_err(|error| error.to_string())
}

fn strip_xml(xml: &str) -> String {
    let tag_regex = Regex::new(r"<[^>]+>").unwrap();
    tag_regex
        .replace_all(xml, " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

#[allow(dead_code)]
fn is_supported_file(path: &Path) -> bool {
    matches!(
        extension(path).as_str(),
        ".pdf"
            | ".docx"
            | ".pptx"
            | ".xlsx"
            | ".csv"
            | ".txt"
            | ".md"
            | ".png"
            | ".jpg"
            | ".jpeg"
            | ".gif"
            | ".webp"
    )
}

fn should_index_path(path: &Path, settings: &SafetySettings) -> Result<bool, String> {
    let extension = extension(path);
    if !is_supported_file(path) {
        return Ok(false);
    }
    if !settings
        .allowed_extensions
        .iter()
        .any(|allowed| allowed.eq_ignore_ascii_case(&extension))
    {
        return Ok(false);
    }
    let lower_path = path.to_string_lossy().to_lowercase();
    if settings
        .excluded_path_fragments
        .iter()
        .any(|fragment| lower_path.contains(&fragment.to_lowercase()))
    {
        return Ok(false);
    }
    let max_bytes = settings.max_file_size_mb.max(1) as u64 * 1024 * 1024;
    let size = fs::metadata(path).map_err(|error| error.to_string())?.len();
    Ok(size <= max_bytes)
}

fn extension(path: &Path) -> String {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| format!(".{}", extension.to_lowercase()))
        .unwrap_or_default()
}

fn file_type_from_extension(extension: &str) -> String {
    match extension {
        ".pdf" => "pdf",
        ".docx" => "document",
        ".pptx" => "presentation",
        ".xlsx" | ".csv" => "spreadsheet",
        ".txt" => "text",
        ".md" => "markdown",
        ".png" | ".jpg" | ".jpeg" | ".gif" | ".webp" => "image",
        _ => "unknown",
    }
    .to_string()
}

fn hash_file(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|error| error.to_string())?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 8192];
    loop {
        let read = file.read(&mut buffer).map_err(|error| error.to_string())?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

fn duplicate_candidate_count(files: &[FileRecord]) -> i64 {
    duplicate_ids(files).len() as i64
}

fn duplicate_ids(files: &[FileRecord]) -> HashSet<i64> {
    let mut by_hash: HashMap<String, Vec<i64>> = HashMap::new();
    for file in files {
        if let Some(hash) = &file.content_hash {
            by_hash.entry(hash.clone()).or_default().push(file.id);
        }
    }
    by_hash
        .values()
        .filter(|group| group.len() > 1)
        .flat_map(|group| group.iter().copied())
        .collect()
}

fn detect_department_query(query: &str) -> Option<String> {
    if query.contains("global pv")
        || query.contains("globalpv")
        || query.contains("global pharmacovigilance")
    {
        Some("GlobalPV".to_string())
    } else if query.contains("us pv")
        || query.contains("uspv")
        || query.contains("us pharmacovigilance")
    {
        Some("USPV".to_string())
    } else if query.contains("medical affairs") || query.contains("msl") || query.contains("vizz") {
        Some("USMedicalAffairs".to_string())
    } else if query.contains(" ai")
        || query.contains("ai ")
        || query.contains("artificial intelligence")
        || query.contains("agent")
    {
        Some("AI".to_string())
    } else if query.contains("pharmacovigilance") || query.contains(" pv") {
        Some("GlobalPV".to_string())
    } else {
        None
    }
}

fn detect_file_type_query(query: &str) -> Option<String> {
    if contains_any(query, &["deck", "slides", "powerpoint", "ppt"]) {
        Some("presentation".to_string())
    } else if contains_any(query, &["spreadsheet", "tracker", "xlsx", "csv"]) {
        Some("spreadsheet".to_string())
    } else if contains_any(query, &["doc", "document", "word", "docx"]) {
        Some("document".to_string())
    } else if query.contains("pdf") {
        Some("pdf".to_string())
    } else {
        None
    }
}

fn searchable_terms(query: &str) -> Vec<String> {
    let stop_words: HashSet<&str> = [
        "find",
        "show",
        "files",
        "file",
        "about",
        "that",
        "with",
        "the",
        "latest",
        "newest",
        "most",
        "recent",
        "all",
        "me",
        "i",
        "am",
        "looking",
        "for",
        "related",
        "to",
        "and",
        "or",
        "are",
        "not",
        "named",
        "correctly",
        "which",
        "need",
        "needs",
        "old",
        "unused",
        "stale",
        "clean",
        "cleanup",
        "archive",
        "delete",
    ]
    .into_iter()
    .collect();
    query
        .split(|character: char| !character.is_ascii_alphanumeric())
        .map(str::trim)
        .filter(|term| term.len() > 2 && !stop_words.contains(*term))
        .map(str::to_string)
        .collect()
}

fn contains_any(haystack: &str, needles: &[&str]) -> bool {
    needles.iter().any(|needle| haystack.contains(needle))
}

fn agent_definitions() -> Vec<AgentDefinition> {
    vec![
        agent(
            "master-agent",
            "Master Agent",
            "master",
            "Central orchestrator for local work, sub-agent routing, department context, AI context, audit logging, and confirmations.",
            "active",
            &[
                "route_task",
                "list_agents",
                "register_agent",
                "update_agent_status",
                "show_agent_org_chart",
                "get_dashboard_state",
                "log_master_action",
                "request_user_confirmation",
            ],
            &["local_database_read", "audit_log_write", "user_confirmation"],
            None,
        ),
        agent(
            "file-finder-organizer-agent",
            "File Finder and Organizer Agent",
            "sub-agent",
            "Indexes, watches, searches, previews, classifies, names, versions, and safely organizes local files.",
            "active",
            &[
                "index_folder",
                "watch_folder",
                "search_files",
                "preview_file",
                "classify_file_department",
                "suggest_file_tags",
                "suggest_file_name",
                "suggest_next_version",
                "detect_duplicates",
                "detect_cross_functional_files",
                "propose_rename",
                "execute_rename_after_confirmation",
                "get_file_history",
                "log_action",
            ],
            &[
                "filesystem_read",
                "filesystem_watch",
                "local_database_read",
                "local_database_write",
                "user_confirmation",
            ],
            None,
        ),
        agent(
            "email-agent",
            "Email Agent",
            "sub-agent",
            "Outlook connector agent for mailbox search, message summaries, action extraction, confirmed drafts, and Outlook Web send handoff.",
            "active",
            &["search_email", "draft_email", "record_email_summary", "future_handoff"],
            &["outlook_connector_read", "outlook_web_manual_handoff", "local_email_summary_read", "user_confirmation"],
            Some(vec![
                "Live Graph bridge from dashboard runtime".to_string(),
                "Attachment inspection".to_string(),
                "Thread-aware reply drafting".to_string(),
                "Scheduled send with confirmation".to_string(),
            ]),
        ),
        placeholder_agent(
            "browser-agent",
            "Chrome / Browser Agent",
            "Future agent for permitted Chrome tab, bookmark, history, and page-context workflows.",
            &["Summarize current tab", "Save page context", "Search browser history/bookmarks where permitted"],
        ),
        placeholder_agent(
            "claude-agent",
            "Claude Agent",
            "Future handoff agent for Claude prompts, selected text, files, and manually captured results.",
            &["Create handoff packets", "Track Claude outputs", "Log external AI usage"],
        ),
        placeholder_agent(
            "kodex-agent",
            "Kodex Agent",
            "Future handoff agent for the Kodex app. This is distinct from Codex, the coding assistant building this dashboard.",
            &["Send coding prompts/specs to Kodex", "Track Kodex outputs", "Attach outputs to dashboard tasks"],
        ),
        placeholder_agent(
            "local-app-launcher-agent",
            "Local App Launcher Agent",
            "Future agent for opening local apps and files in the correct desktop application.",
            &["Search installed apps", "Open files in preferred apps", "Log launches"],
        ),
        placeholder_agent(
            "task-agent",
            "Task Agent",
            "Future agent for work queue, extracted tasks, open items, and cross-agent task orchestration.",
            &["Extract tasks from files/email", "Maintain open-item queue", "Coordinate cross-agent workflows"],
        ),
    ]
}

#[allow(clippy::too_many_arguments)]
fn agent(
    id: &str,
    name: &str,
    agent_type: &str,
    description: &str,
    status: &str,
    intents: &[&str],
    permissions: &[&str],
    roadmap: Option<Vec<String>>,
) -> AgentDefinition {
    AgentDefinition {
        id: id.to_string(),
        name: name.to_string(),
        agent_type: agent_type.to_string(),
        description: description.to_string(),
        supported_intents: intents.iter().map(|value| value.to_string()).collect(),
        available_tools: intents
            .iter()
            .map(|intent| AgentTool {
                name: intent.to_string(),
                description: format!("Tool capability: {intent}"),
                input_schema: json!({}),
                output_schema: json!({}),
                permissions_required: permissions.iter().map(|value| value.to_string()).collect(),
            })
            .collect(),
        permissions: permissions.iter().map(|value| value.to_string()).collect(),
        status: status.to_string(),
        last_active_at: Some(now()),
        roadmap,
    }
}

fn placeholder_agent(id: &str, name: &str, description: &str, roadmap: &[&str]) -> AgentDefinition {
    agent(
        id,
        name,
        "placeholder",
        description,
        "planned",
        &["future_handoff"],
        &["future_permission"],
        Some(roadmap.iter().map(|value| value.to_string()).collect()),
    )
}

fn initial_email_agent_state() -> EmailAgentState {
    let timestamp = now();
    EmailAgentState {
        mode: "connector_pending".to_string(),
        status: "ready".to_string(),
        connector_status: "not_checked".to_string(),
        connector_profile: None,
        outlook_url: "https://outlook.cloud.microsoft/mail/".to_string(),
        drafts: vec![EmailDraft {
            id: "test-email-draft".to_string(),
            kind: "new".to_string(),
            source_message_id: None,
            to: String::new(),
            subject: "Test".to_string(),
            body: "Test".to_string(),
            status: "draft".to_string(),
            requires_confirmation: true,
            confirmed_by_user: false,
            created_at: timestamp.clone(),
        }],
        folders: Vec::new(),
        selected_folder_id: None,
        inbox: Vec::new(),
        total_mailbox_messages: None,
        synced_mailbox_messages: Some(0),
        can_load_more_mailbox: Some(false),
        sync_source: None,
        last_sync_error: None,
        selected_message_id: None,
        mailbox_search_query: String::new(),
        mailbox_search_results: Vec::new(),
        tasks: Vec::new(),
        summaries: Vec::new(),
        search_query: String::new(),
        search_results: Vec::new(),
        last_action: Some(
            "Sync Outlook to load live mailbox context into the dashboard.".to_string(),
        ),
    }
}

fn build_org_chart() -> AgentOrgNode {
    let agents = agent_definitions();
    let master = agents
        .iter()
        .find(|agent| agent.id == "master-agent")
        .cloned()
        .unwrap();
    AgentOrgNode {
        id: master.id,
        name: master.name,
        status: master.status,
        description: master.description,
        capabilities: master
            .available_tools
            .iter()
            .map(|tool| tool.name.clone())
            .collect(),
        children: Some(
            agents
                .into_iter()
                .filter(|agent| agent.id != "master-agent")
                .map(|agent| AgentOrgNode {
                    id: agent.id,
                    name: agent.name,
                    status: agent.status,
                    description: agent.description,
                    capabilities: agent.supported_intents,
                    children: None,
                })
                .collect(),
        ),
    }
}

fn system_time_to_rfc3339(time: SystemTime) -> String {
    DateTime::<Utc>::from(time).to_rfc3339()
}

fn now() -> String {
    Utc::now().to_rfc3339()
}

fn truncate(value: &str, max_chars: usize) -> String {
    value.chars().take(max_chars).collect()
}

fn to_string_error<E: std::fmt::Display>(error: E) -> String {
    error.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    static ENV_LOCK: Mutex<()> = Mutex::new(());

    fn test_settings_db(name: &str) -> (PathBuf, Connection) {
        let root = std::env::temp_dir().join(format!(
            "master-agent-dashboard-{name}-{}",
            Utc::now().timestamp_nanos_opt().unwrap_or_default()
        ));
        fs::create_dir_all(&root).expect("create temp test root");
        let db_path = root.join("dashboard.sqlite");
        ensure_database(&db_path).expect("create test db");
        let conn = connection(&db_path).expect("connect test db");
        (root, conn)
    }

    fn test_email_folder(id: &str, name: &str, kind: Option<&str>) -> EmailFolder {
        EmailFolder {
            id: id.to_string(),
            name: name.to_string(),
            path: name.to_string(),
            total_count: 10,
            unread_count: 2,
            kind: kind.map(|value| value.to_string()),
        }
    }

    fn test_email_message() -> EmailMailboxMessage {
        EmailMailboxMessage {
            id: "message-1".to_string(),
            subject: "Review needed for launch checklist".to_string(),
            from: "Alex Reviewer".to_string(),
            from_email: "alex@example.com".to_string(),
            to: vec!["ethan@example.com".to_string()],
            preview: "Please review the launch checklist and confirm the due date.".to_string(),
            received_at: "2026-06-24T12:00:00Z".to_string(),
            is_read: false,
            has_attachments: true,
            categories: vec!["review".to_string()],
            importance: Some("high".to_string()),
            body: Some(
                "Please review the launch checklist today. We need confirmation before the Friday deadline."
                    .to_string(),
            ),
            attachments: Some(vec![EmailAttachment {
                id: "attachment-1".to_string(),
                name: "launch-checklist.docx".to_string(),
                size: 2048,
                content_type: Some("application/vnd.openxmlformats-officedocument.wordprocessingml.document".to_string()),
            }]),
            folder_id: Some("inbox".to_string()),
            web_link: None,
        }
    }

    #[test]
    fn graph_selected_folder_resolves_inbox_to_real_folder_id() {
        let folders = vec![
            test_email_folder("archive-real-id", "Archive", Some("archive")),
            test_email_folder("inbox-real-id", "Inbox", Some("inbox")),
        ];

        let selected =
            graph_selected_folder(&folders, Some("inbox".to_string())).expect("select inbox");

        assert_eq!(selected.id, "inbox-real-id");
    }

    #[test]
    fn graph_selected_folder_falls_back_when_cached_folder_id_is_stale() {
        let folders = vec![
            test_email_folder("inbox-real-id", "Inbox", Some("inbox")),
            test_email_folder("sent-real-id", "Sent Items", Some("sent")),
        ];

        let selected = graph_selected_folder(&folders, Some("old-cached-folder-id".to_string()))
            .expect("fallback inbox");

        assert_eq!(selected.id, "inbox-real-id");
    }

    #[test]
    fn anthropic_key_validation_rejects_non_anthropic_secret_shape() {
        let message = anthropic_key_validation_message("not-a-secret", "settings")
            .expect("invalid key should be rejected");

        assert!(message.contains("starts with sk-ant-"));
    }

    #[test]
    fn anthropic_key_validation_accepts_anthropic_secret_shape() {
        let key = format!("sk-ant-api03-{}", "a".repeat(64));

        assert!(anthropic_key_validation_message(&key, "settings").is_none());
    }

    #[test]
    fn openai_status_marks_missing_key_not_ready() {
        let _guard = ENV_LOCK.lock().expect("env lock");
        let previous_key = std::env::var("ANTHROPIC_API_KEY").ok();
        std::env::remove_var("ANTHROPIC_API_KEY");
        let (root, conn) = test_settings_db("openai-status-missing");

        let status = openai_status(&conn).expect("status");

        assert!(!status.configured);
        assert!(!status.ready);
        assert_eq!(status.source, "missing");
        assert!(status.label.contains("not configured"));

        drop(conn);
        fs::remove_dir_all(root).ok();
        if let Some(value) = previous_key {
            std::env::set_var("ANTHROPIC_API_KEY", value);
        }
    }

    #[test]
    fn openai_status_marks_invalid_saved_key_configured_but_not_ready() {
        let (root, conn) = test_settings_db("openai-status-invalid");
        save_app_setting(&conn, EMAIL_AI_API_KEY_SETTING, "not-a-secret").expect("save key");

        let status = openai_status(&conn).expect("status");

        assert!(status.configured);
        assert!(!status.ready);
        assert_eq!(status.source, "settings");
        assert!(status.label.contains("does not look like an Anthropic API key"));

        drop(conn);
        fs::remove_dir_all(root).ok();
    }

    #[test]
    fn openai_status_marks_valid_saved_key_ready() {
        let (root, conn) = test_settings_db("openai-status-valid");
        let key = format!("sk-ant-api03-{}", "a".repeat(64));
        save_app_setting(&conn, EMAIL_AI_API_KEY_SETTING, &key).expect("save key");
        save_app_setting(&conn, EMAIL_AI_MODEL_SETTING, "Sonnet 4.7").expect("save model");

        let status = openai_status(&conn).expect("status");

        assert!(status.configured);
        assert!(status.ready);
        assert_eq!(status.source, "settings");
        assert_eq!(status.model, DEFAULT_CLAUDE_EMAIL_MODEL);

        drop(conn);
        fs::remove_dir_all(root).ok();
    }

    #[test]
    fn normalize_claude_model_handles_friendly_sonnet_label() {
        assert_eq!(normalize_claude_model("Sonnet 4.7"), "claude-sonnet-4-6");
    }

    #[test]
    fn local_email_ai_summary_returns_usable_result() {
        let result = local_email_ai_result(
            "summary".to_string(),
            test_email_message(),
            "local-fallback".to_string(),
        )
        .expect("local summary");

        assert_eq!(result.source, "local_fallback");
        assert!(result.text.contains("This came from"));
        assert!(result.text.contains("likely next step"));
        assert!(!result.text.contains("Actions / owners:"));
    }

    #[test]
    fn local_email_ai_reply_returns_confirmable_draft() {
        let result = local_email_ai_result(
            "reply".to_string(),
            test_email_message(),
            "local-fallback".to_string(),
        )
        .expect("local reply");

        assert_eq!(result.source, "local_fallback");
        assert!(result.text.contains("Hi Alex"));
        assert!(result.text.contains("not an AI-reviewed response"));
    }

    #[test]
    fn claude_reply_prompt_requires_thread_review() {
        let prompt = email_ai_prompt("reply", &test_email_message(), None).expect("reply prompt");

        assert!(prompt.contains("Review the complete Outlook email/thread"));
        assert!(prompt.contains("latest sender's ask"));
        assert!(prompt.contains("Do not write a generic acknowledgement"));
        assert!(prompt.contains("Do not ask clarifying questions"));
        assert!(prompt.contains("Do not say 'no reply is recommended.'"));
    }

    #[test]
    fn confirmed_rename_moves_file_and_clears_stale_suggestion() {
        let root = std::env::temp_dir().join(format!(
            "master-agent-dashboard-rename-test-{}",
            Utc::now().timestamp_nanos_opt().unwrap_or_default()
        ));
        fs::create_dir_all(&root).expect("create temp test root");
        let db_path = root.join("dashboard.sqlite");
        let source_path = root.join("AE intake global process final final.txt");
        fs::write(&source_path, "AE intake global process final final").expect("write source file");

        ensure_database(&db_path).expect("create test db");
        let conn = connection(&db_path).expect("connect test db");
        let file_id = index_single_file(&conn, &source_path).expect("index source file");
        let request = propose_rename_internal(&conn, file_id, Some("test rename"))
            .expect("create rename proposal");
        let proposed_filename = request
            .proposed_filename
            .clone()
            .expect("proposed filename");
        let proposed_path = request.proposed_path.clone().expect("proposed path");
        let proposed_json = json!({
            "fileId": file_id,
            "proposedFilename": proposed_filename,
            "proposedPath": proposed_path
        });

        execute_confirmed_rename(
            &conn,
            request.action_log_id,
            Some(file_id.to_string()),
            &proposed_json,
        )
        .expect("execute confirmed rename");

        let renamed = get_file(&conn, file_id).expect("load renamed file");
        assert!(!source_path.exists());
        assert!(Path::new(&renamed.current_path).exists());
        assert_eq!(renamed.current_name, proposed_filename);
        assert!(renamed.suggested_rename.is_none());
        assert!(!renamed.needs_rename_review);

        drop(conn);
        fs::remove_dir_all(&root).ok();
    }
}

// ===========================================================================
// Command Center: Launcher, Tasks, and Notes
// ---------------------------------------------------------------------------
// These power the "one-stop shop" surfaces: launching local apps / URLs and a
// persistent SQLite-backed work queue + quick notes. Launching is the only
// mutation here that reaches outside the app, so every launch is recorded in
// launch_history and the audit log.
// ===========================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TaskItem {
    id: i64,
    title: String,
    notes: Option<String>,
    status: String,
    priority: String,
    due_date: Option<String>,
    source: Option<String>,
    created_at: String,
    updated_at: String,
    completed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NoteItem {
    id: i64,
    title: String,
    body: String,
    pinned: bool,
    created_at: String,
    updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LaunchHistoryEntry {
    id: i64,
    kind: String,
    label: String,
    target: String,
    launched_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LaunchResult {
    ok: bool,
    kind: String,
    label: String,
    target: String,
    message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProductivitySnapshot {
    tasks: Vec<TaskItem>,
    notes: Vec<NoteItem>,
    recent_launches: Vec<LaunchHistoryEntry>,
    open_task_count: usize,
}

fn load_tasks(conn: &Connection) -> Result<Vec<TaskItem>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, title, notes, status, priority, due_date, source, created_at, updated_at, completed_at
             FROM tasks
             ORDER BY (status = 'done') ASC,
                      CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END ASC,
                      datetime(created_at) DESC",
        )
        .map_err(to_string_error)?;
    let rows = stmt
        .query_map([], |row| {
            Ok(TaskItem {
                id: row.get(0)?,
                title: row.get(1)?,
                notes: row.get(2)?,
                status: row.get(3)?,
                priority: row.get(4)?,
                due_date: row.get(5)?,
                source: row.get(6)?,
                created_at: row.get(7)?,
                updated_at: row.get(8)?,
                completed_at: row.get(9)?,
            })
        })
        .map_err(to_string_error)?;
    let mut tasks = Vec::new();
    for row in rows {
        tasks.push(row.map_err(to_string_error)?);
    }
    Ok(tasks)
}

fn load_notes(conn: &Connection) -> Result<Vec<NoteItem>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, title, body, pinned, created_at, updated_at
             FROM notes
             ORDER BY pinned DESC, datetime(updated_at) DESC",
        )
        .map_err(to_string_error)?;
    let rows = stmt
        .query_map([], |row| {
            Ok(NoteItem {
                id: row.get(0)?,
                title: row.get(1)?,
                body: row.get(2)?,
                pinned: row.get::<_, i64>(3)? != 0,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })
        .map_err(to_string_error)?;
    let mut notes = Vec::new();
    for row in rows {
        notes.push(row.map_err(to_string_error)?);
    }
    Ok(notes)
}

fn load_recent_launches(
    conn: &Connection,
    limit: usize,
) -> Result<Vec<LaunchHistoryEntry>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, kind, label, target, launched_at FROM launch_history
             ORDER BY datetime(launched_at) DESC LIMIT ?1",
        )
        .map_err(to_string_error)?;
    let rows = stmt
        .query_map(params![limit as i64], |row| {
            Ok(LaunchHistoryEntry {
                id: row.get(0)?,
                kind: row.get(1)?,
                label: row.get(2)?,
                target: row.get(3)?,
                launched_at: row.get(4)?,
            })
        })
        .map_err(to_string_error)?;
    let mut entries = Vec::new();
    for row in rows {
        entries.push(row.map_err(to_string_error)?);
    }
    Ok(entries)
}

fn productivity_snapshot(conn: &Connection) -> Result<ProductivitySnapshot, String> {
    let tasks = load_tasks(conn)?;
    let open_task_count = tasks.iter().filter(|t| t.status != "done").count();
    Ok(ProductivitySnapshot {
        notes: load_notes(conn)?,
        recent_launches: load_recent_launches(conn, 12)?,
        open_task_count,
        tasks,
    })
}

#[tauri::command]
fn get_productivity_snapshot(state: State<AppState>) -> Result<ProductivitySnapshot, String> {
    let conn = connection(&state.db_path)?;
    productivity_snapshot(&conn)
}

#[tauri::command(rename_all = "camelCase")]
fn create_task(
    title: String,
    notes: Option<String>,
    priority: Option<String>,
    due_date: Option<String>,
    source: Option<String>,
    state: State<AppState>,
) -> Result<ProductivitySnapshot, String> {
    let title = title.trim().to_string();
    if title.is_empty() {
        return Err("A task needs a title.".to_string());
    }
    let conn = connection(&state.db_path)?;
    let priority = priority.unwrap_or_else(|| "normal".to_string());
    let timestamp = now();
    conn.execute(
        "INSERT INTO tasks (title, notes, status, priority, due_date, source, created_at, updated_at)
         VALUES (?1, ?2, 'open', ?3, ?4, ?5, ?6, ?6)",
        params![title, notes, priority, due_date, source, timestamp],
    )
    .map_err(to_string_error)?;
    log_action(
        &conn,
        "User",
        "Task Agent",
        Some(&title),
        Some("add_task"),
        "create_task",
        Some("task"),
        Some(&conn.last_insert_rowid().to_string()),
        None,
        None,
        "not_required",
        Some("Added a task to the local work queue."),
        None,
    )?;
    productivity_snapshot(&conn)
}

#[tauri::command(rename_all = "camelCase")]
fn set_task_status(
    id: i64,
    status: String,
    state: State<AppState>,
) -> Result<ProductivitySnapshot, String> {
    let conn = connection(&state.db_path)?;
    let completed_at = if status == "done" { Some(now()) } else { None };
    conn.execute(
        "UPDATE tasks SET status = ?2, completed_at = ?3, updated_at = ?4 WHERE id = ?1",
        params![id, status, completed_at, now()],
    )
    .map_err(to_string_error)?;
    productivity_snapshot(&conn)
}

#[tauri::command(rename_all = "camelCase")]
fn update_task(
    id: i64,
    title: Option<String>,
    notes: Option<String>,
    priority: Option<String>,
    due_date: Option<String>,
    state: State<AppState>,
) -> Result<ProductivitySnapshot, String> {
    let conn = connection(&state.db_path)?;
    conn.execute(
        "UPDATE tasks SET
            title = COALESCE(?2, title),
            notes = COALESCE(?3, notes),
            priority = COALESCE(?4, priority),
            due_date = COALESCE(?5, due_date),
            updated_at = ?6
         WHERE id = ?1",
        params![id, title, notes, priority, due_date, now()],
    )
    .map_err(to_string_error)?;
    productivity_snapshot(&conn)
}

#[tauri::command(rename_all = "camelCase")]
fn delete_task(id: i64, state: State<AppState>) -> Result<ProductivitySnapshot, String> {
    let conn = connection(&state.db_path)?;
    conn.execute("DELETE FROM tasks WHERE id = ?1", params![id])
        .map_err(to_string_error)?;
    productivity_snapshot(&conn)
}

#[tauri::command(rename_all = "camelCase")]
fn create_note(
    title: Option<String>,
    body: Option<String>,
    state: State<AppState>,
) -> Result<ProductivitySnapshot, String> {
    let conn = connection(&state.db_path)?;
    let title = title.unwrap_or_default();
    let body = body.unwrap_or_default();
    if title.trim().is_empty() && body.trim().is_empty() {
        return Err("A note needs a title or body.".to_string());
    }
    let title = if title.trim().is_empty() {
        body.lines()
            .next()
            .unwrap_or("Untitled note")
            .chars()
            .take(60)
            .collect()
    } else {
        title
    };
    let timestamp = now();
    conn.execute(
        "INSERT INTO notes (title, body, pinned, created_at, updated_at) VALUES (?1, ?2, 0, ?3, ?3)",
        params![title, body, timestamp],
    )
    .map_err(to_string_error)?;
    productivity_snapshot(&conn)
}

#[tauri::command(rename_all = "camelCase")]
fn update_note(
    id: i64,
    title: Option<String>,
    body: Option<String>,
    pinned: Option<bool>,
    state: State<AppState>,
) -> Result<ProductivitySnapshot, String> {
    let conn = connection(&state.db_path)?;
    let pinned_int = pinned.map(|p| if p { 1_i64 } else { 0_i64 });
    conn.execute(
        "UPDATE notes SET
            title = COALESCE(?2, title),
            body = COALESCE(?3, body),
            pinned = COALESCE(?4, pinned),
            updated_at = ?5
         WHERE id = ?1",
        params![id, title, body, pinned_int, now()],
    )
    .map_err(to_string_error)?;
    productivity_snapshot(&conn)
}

#[tauri::command(rename_all = "camelCase")]
fn delete_note(id: i64, state: State<AppState>) -> Result<ProductivitySnapshot, String> {
    let conn = connection(&state.db_path)?;
    conn.execute("DELETE FROM notes WHERE id = ?1", params![id])
        .map_err(to_string_error)?;
    productivity_snapshot(&conn)
}

/// Launch an app, URL, file path, or "program + argument" pair through the
/// Windows shell. Args are passed individually (never concatenated into one
/// shell string) so they are not re-parsed for shell metacharacters.
#[tauri::command(rename_all = "camelCase")]
fn launch_target(
    label: String,
    kind: String,
    target: String,
    arg: Option<String>,
    state: State<AppState>,
) -> Result<LaunchResult, String> {
    let target = target.trim().to_string();
    if target.is_empty() {
        return Err("Nothing to launch — the target was empty.".to_string());
    }

    // cmd /C start "" <target> [arg]
    // The empty "" is the window title start.exe expects before the program.
    let mut command = Command::new("cmd");
    command.arg("/C").arg("start").arg("").arg(&target);
    if let Some(ref extra) = arg {
        if !extra.trim().is_empty() {
            command.arg(extra);
        }
    }

    command
        .spawn()
        .map_err(|error| format!("Could not launch {}: {}", label, error))?;

    let conn = connection(&state.db_path)?;
    let recorded_target = match &arg {
        Some(extra) if !extra.trim().is_empty() => format!("{} {}", target, extra),
        _ => target.clone(),
    };
    conn.execute(
        "INSERT INTO launch_history (kind, label, target, launched_at) VALUES (?1, ?2, ?3, ?4)",
        params![kind, label, recorded_target, now()],
    )
    .map_err(to_string_error)?;
    log_action(
        &conn,
        "User",
        "Local App Launcher Agent",
        Some(&label),
        Some("launch_target"),
        "launch_target",
        Some(&kind),
        None,
        None,
        Some(&recorded_target),
        "not_required",
        Some(&format!("Launched {}.", label)),
        None,
    )?;

    Ok(LaunchResult {
        ok: true,
        kind,
        label: label.clone(),
        target: recorded_target,
        message: format!("Launched {}.", label),
    })
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            fs::create_dir_all(&data_dir)?;
            let db_path = data_dir.join("dashboard.sqlite");
            ensure_database(&db_path).map_err(std::io::Error::other)?;
            app.manage(AppState {
                db_path,
                watchers: Mutex::new(HashMap::new()),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            initialize_app,
            get_dashboard_state,
            index_folder,
            update_safety_settings,
            search_files,
            preview_file,
            open_indexed_file,
            reveal_indexed_file,
            run_master_command,
            propose_rename,
            propose_archive,
            propose_standard_file,
            resolve_confirmation,
            get_graph_connection_status,
            get_app_runtime_info,
            start_graph_auth,
            get_openai_connection_status,
            save_openai_api_key,
            clear_openai_api_key,
            generate_email_ai,
            compose_email_ai,
            generate_claude_hub,
            sync_outlook_mailbox,
            create_outlook_draft,
            send_outlook_draft,
            fetch_outlook_message_details,
            run_outlook_message_action,
            get_productivity_snapshot,
            create_task,
            update_task,
            set_task_status,
            delete_task,
            create_note,
            update_note,
            delete_note,
            launch_target
        ])
        .run(tauri::generate_context!())
        .expect("error while running Master Agent Dashboard");
}
