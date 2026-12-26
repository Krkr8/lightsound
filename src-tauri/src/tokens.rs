//! Spotify tokens in Windows Credential Manager (service "lightsound", users "webapi" and
//! "metadata"). The page only ever gets access tokens: refresh tokens stay in this process,
//! so nothing running in the page (the Spotify SDK iframe, a library) can read one.

use std::future::Future;

use serde::{Deserialize, Serialize};
use tauri::State;

pub const SERVICE: &str = "lightsound";
pub const TOKEN_URL: &str = "https://accounts.spotify.com/api/token";
/// As `TOKEN_MS` in core/auth.ts: a connection can die without a word.
const TOKEN_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);

/// The two sign-ins. Anything else from the page is refused, so it can't reach other entries.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    WebApi,
    Metadata,
}

impl Kind {
    pub fn parse(s: &str) -> Result<Kind, AuthError> {
        match s {
            "webapi" => Ok(Kind::WebApi),
            "metadata" => Ok(Kind::Metadata),
            _ => Err(AuthError::invalid("token kind")),
        }
    }

    pub fn user(self) -> &'static str {
        match self {
            Kind::WebApi => "webapi",
            Kind::Metadata => "metadata",
        }
    }

    fn index(self) -> usize {
        self as usize
    }
}

/// An error the page turns back into `OAuthError(code, message)`; codes and messages match
/// `core/oauth.ts`, plus "not-signed-in" and "invalid".
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct AuthError {
    pub code: &'static str,
    pub message: String,
}

impl AuthError {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        AuthError { code, message: message.into() }
    }
    pub fn port_in_use(port: u16) -> Self {
        Self::new("port-in-use", format!("Port {port} is in use by another program. Close it and try again."))
    }
    pub fn denied(e: &str) -> Self {
        Self::new("denied", format!("Spotify sign-in was cancelled ({e})."))
    }
    pub fn state_mismatch() -> Self {
        Self::new("state-mismatch", "The sign-in response did not match this request. Try again.")
    }
    pub fn timeout() -> Self {
        Self::new(
            "timeout",
            "Sign-in timed out. If Spotify showed \"redirect_uri: Not matching configuration\", the redirect URI in your Spotify app doesn't exactly match. Fix it and try again.",
        )
    }
    pub fn cancelled() -> Self {
        Self::new("cancelled", "Sign-in cancelled.")
    }
    pub fn http(m: impl std::fmt::Display) -> Self {
        Self::new("http", format!("Sign-in failed: {m}"))
    }
    pub fn no_refresh_token() -> Self {
        Self::new("no-refresh-token", "Spotify did not return a refresh token.")
    }
    pub fn revoked() -> Self {
        Self::new("revoked", "Your Spotify library access expired. Connect your library again.")
    }
    pub fn not_signed_in() -> Self {
        Self::new("not-signed-in", "Not signed in.")
    }
    pub fn invalid(what: &str) -> Self {
        Self::new("invalid", format!("Invalid {what}."))
    }
}

impl std::fmt::Display for AuthError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

/// The stored token. 0.x wrote `expires_at` and no scopes; both still load.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Token {
    pub access: String,
    pub refresh: String,
    #[serde(rename = "expiresAt", alias = "expires_at")]
    pub expires_at: i64,
    #[serde(default)]
    pub scopes: Vec<String>,
}

impl Token {
    /// Same rule as `needsRefresh` in core/auth.ts.
    pub fn needs_refresh(&self, now: i64) -> bool {
        self.expires_at - 60 < now
    }
}

/// What the page may see of a token. There is deliberately no refresh field.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicToken {
    pub access: String,
    pub expires_at: i64,
    pub scopes: Vec<String>,
}

impl From<&Token> for PublicToken {
    fn from(t: &Token) -> Self {
        PublicToken { access: t.access.clone(), expires_at: t.expires_at, scopes: t.scopes.clone() }
    }
}

/// Where token JSON is kept: Credential Manager in the app, a map in tests.
pub trait Vault: Send + Sync {
    fn get(&self, user: &str) -> Option<String>;
    fn set(&self, user: &str, value: &str) -> Result<(), String>;
    fn delete(&self, user: &str);
}

pub struct KeyringVault;

impl Vault for KeyringVault {
    fn get(&self, user: &str) -> Option<String> {
        keyring::Entry::new(SERVICE, user).ok()?.get_password().ok()
    }
    fn set(&self, user: &str, value: &str) -> Result<(), String> {
        keyring::Entry::new(SERVICE, user)
            .and_then(|e| e.set_password(value))
            .map_err(|e| e.to_string())
    }
    fn delete(&self, user: &str) {
        if let Ok(e) = keyring::Entry::new(SERVICE, user) {
            let _ = e.delete_credential();
        }
    }
}

#[cfg(test)]
#[derive(Default)]
pub struct MemVault(std::sync::Mutex<std::collections::HashMap<String, String>>);

#[cfg(test)]
impl Vault for MemVault {
    fn get(&self, user: &str) -> Option<String> {
        self.0.lock().unwrap().get(user).cloned()
    }
    fn set(&self, user: &str, value: &str) -> Result<(), String> {
        self.0.lock().unwrap().insert(user.into(), value.into());
        Ok(())
    }
    fn delete(&self, user: &str) {
        self.0.lock().unwrap().remove(user);
    }
}

pub struct Tokens {
    vault: Box<dyn Vault>,
    /// One refresh at a time per kind: Spotify may rotate the refresh token, and a second
    /// refresh with the old one would come back `invalid_grant` and sign the user out.
    locks: [tokio::sync::Mutex<()>; 2],
}

impl Tokens {
    pub fn new(vault: Box<dyn Vault>) -> Self {
        Tokens { vault, locks: Default::default() }
    }

    pub fn load(&self, kind: Kind) -> Option<Token> {
        serde_json::from_str(&self.vault.get(kind.user())?).ok()
    }

    pub fn save(&self, kind: Kind, t: &Token) -> Result<(), AuthError> {
        let json = serde_json::to_string(t).map_err(AuthError::http)?;
        self.vault.set(kind.user(), &json).map_err(AuthError::http)
    }

    pub fn clear(&self, kind: Option<Kind>) {
        match kind {
            Some(k) => self.vault.delete(k.user()),
            None => {
                self.vault.delete(Kind::WebApi.user());
                self.vault.delete(Kind::Metadata.user());
            }
        }
    }

    /// A usable access token, refreshed when within 60 s of expiry or when `force` is set
    /// (after a 401). A revoked refresh token clears the entry.
    pub async fn access<F, Fut>(&self, kind: Kind, force: bool, now: i64, refresh: F) -> Result<Token, AuthError>
    where
        F: FnOnce(Token) -> Fut,
        Fut: Future<Output = Result<Token, AuthError>>,
    {
        let _one = self.locks[kind.index()].lock().await;
        let old = self.load(kind).ok_or_else(AuthError::not_signed_in)?;
        if !force && !old.needs_refresh(now) {
            return Ok(old);
        }
        match refresh(old).await {
            Ok(t) => {
                self.save(kind, &t)?;
                Ok(t)
            }
            Err(e) => {
                if e.code == "revoked" {
                    self.clear(Some(kind));
                }
                Err(e)
            }
        }
    }
}

pub fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Turns the token endpoint's reply into a Token (same rules as `tokenRequest` in core/auth.ts).
pub fn parse_token_response(
    status: u16,
    body: &str,
    old_refresh: Option<&str>,
    old_scopes: &[String],
    now: i64,
) -> Result<Token, AuthError> {
    #[derive(Deserialize)]
    struct Reply {
        access_token: Option<String>,
        refresh_token: Option<String>,
        expires_in: Option<i64>,
        scope: Option<String>,
        error: Option<String>,
    }
    let reply: Option<Reply> = serde_json::from_str(body).ok();
    if status != 200 {
        if reply.and_then(|r| r.error).as_deref() == Some("invalid_grant") {
            return Err(AuthError::revoked());
        }
        return Err(AuthError::http(format!("token endpoint returned {status}")));
    }
    let r = reply.ok_or_else(|| AuthError::http("unexpected token response"))?;
    let (Some(access), Some(expires_in)) = (r.access_token, r.expires_in) else {
        return Err(AuthError::http("unexpected token response"));
    };
    let refresh = r
        .refresh_token
        .or_else(|| old_refresh.map(str::to_string))
        .ok_or_else(AuthError::no_refresh_token)?;
    let scopes = match r.scope.as_deref() {
        Some(s) if !s.trim().is_empty() => s.split_whitespace().map(str::to_string).collect(),
        _ => old_scopes.to_vec(),
    };
    Ok(Token { access, refresh, expires_at: now + expires_in, scopes })
}

/// POSTs a form to Spotify's token endpoint.
pub async fn token_request(
    form: &[(&str, &str)],
    old_refresh: Option<&str>,
    old_scopes: &[String],
) -> Result<Token, AuthError> {
    let resp = reqwest::Client::builder()
        .timeout(TOKEN_TIMEOUT)
        .build()
        .map_err(AuthError::http)?
        .post(TOKEN_URL)
        .form(form)
        .send()
        .await
        .map_err(AuthError::http)?;
    let status = resp.status().as_u16();
    let body = resp.text().await.map_err(AuthError::http)?;
    parse_token_response(status, &body, old_refresh, old_scopes, now_secs())
}

async fn refresh_token(client_id: String, old: Token) -> Result<Token, AuthError> {
    token_request(
        &[("grant_type", "refresh_token"), ("refresh_token", &old.refresh), ("client_id", &client_id)],
        Some(&old.refresh),
        &old.scopes,
    )
    .await
}

/// Client IDs are 32 hex characters; this only keeps odd input out of the form body.
pub fn check_client_id(id: &str) -> Result<(), AuthError> {
    if !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric()) {
        Ok(())
    } else {
        Err(AuthError::invalid("Client ID"))
    }
}

#[tauri::command]
pub fn token_get(tokens: State<'_, Tokens>, kind: String) -> Result<Option<PublicToken>, AuthError> {
    Ok(tokens.load(Kind::parse(&kind)?).as_ref().map(PublicToken::from))
}

#[tauri::command]
pub async fn token_access(
    tokens: State<'_, Tokens>,
    kind: String,
    client_id: String,
    force: bool,
) -> Result<PublicToken, AuthError> {
    let kind = Kind::parse(&kind)?;
    check_client_id(&client_id)?;
    let t = tokens.access(kind, force, now_secs(), |old| refresh_token(client_id, old)).await?;
    Ok(PublicToken::from(&t))
}

#[tauri::command]
pub fn token_clear(tokens: State<'_, Tokens>, kind: Option<String>) -> Result<(), AuthError> {
    let kind = kind.as_deref().map(Kind::parse).transpose()?;
    tokens.clear(kind);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn token(expires_at: i64) -> Token {
        Token { access: "a".into(), refresh: "r".into(), expires_at, scopes: vec!["streaming".into()] }
    }

    fn store_with(kind: Kind, t: &Token) -> Tokens {
        let s = Tokens::new(Box::new(MemVault::default()));
        s.save(kind, t).unwrap();
        s
    }

    #[test]
    fn legacy_entry_loads() {
        let v = MemVault::default();
        v.set("webapi", r#"{"access":"a","refresh":"r","expires_at":1}"#).unwrap();
        let s = Tokens::new(Box::new(v));
        assert_eq!(
            s.load(Kind::WebApi),
            Some(Token { access: "a".into(), refresh: "r".into(), expires_at: 1, scopes: vec![] })
        );
    }

    /// Real Credential Manager; run on Windows with `cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn keyring_roundtrip() {
        let v = KeyringVault;
        v.set("selftest", "x1").unwrap();
        assert_eq!(v.get("selftest").as_deref(), Some("x1"));
        v.delete("selftest");
        assert_eq!(v.get("selftest"), None);
    }

    #[test]
    fn saved_token_uses_the_core_shape() {
        let s = store_with(Kind::Metadata, &token(5));
        let raw = s.vault.get("metadata").unwrap();
        let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(v["expiresAt"], 5);
        assert!(v.get("expires_at").is_none());
    }

    #[test]
    fn broken_entry_is_signed_out() {
        let v = MemVault::default();
        v.set("webapi", "not json").unwrap();
        assert_eq!(Tokens::new(Box::new(v)).load(Kind::WebApi), None);
    }

    #[test]
    fn public_token_has_no_refresh() {
        let t = Token { refresh: "REFRESH-SECRET".into(), ..token(7) };
        let v = serde_json::to_value(PublicToken::from(&t)).unwrap();
        let keys: Vec<&String> = v.as_object().unwrap().keys().collect();
        assert_eq!(keys, ["access", "expiresAt", "scopes"]);
        assert!(!v.to_string().contains("REFRESH-SECRET"));
    }

    #[test]
    fn unknown_kind_is_refused() {
        assert_eq!(Kind::parse("other").unwrap_err().code, "invalid");
        assert_eq!(Kind::parse("webapi").unwrap(), Kind::WebApi);
    }

    #[test]
    fn client_id_is_checked() {
        assert!(check_client_id("0123456789abcdef0123456789abcdef").is_ok());
        assert!(check_client_id("").is_err());
        assert!(check_client_id("abc&grant_type=x").is_err());
    }

    #[tokio::test]
    async fn fresh_token_is_returned_without_refresh() {
        let s = store_with(Kind::WebApi, &token(1000));
        let r = s.access(Kind::WebApi, false, 100, |_| async { panic!("no refresh expected") }).await;
        assert_eq!(r.unwrap().access, "a");
    }

    #[tokio::test]
    async fn expiring_token_is_refreshed_and_saved() {
        let s = store_with(Kind::WebApi, &token(150));
        let r = s
            .access(Kind::WebApi, false, 100, |old| async move {
                assert_eq!(old.refresh, "r");
                Ok(Token { access: "a2".into(), refresh: "r2".into(), expires_at: 3700, scopes: old.scopes })
            })
            .await;
        assert_eq!(r.unwrap().access, "a2");
        assert_eq!(s.load(Kind::WebApi).unwrap().refresh, "r2");
    }

    #[tokio::test]
    async fn force_refreshes_a_fresh_token() {
        let s = store_with(Kind::WebApi, &token(1000));
        let r = s
            .access(Kind::WebApi, true, 100, |old| async move { Ok(Token { access: "a2".into(), ..old }) })
            .await;
        assert_eq!(r.unwrap().access, "a2");
    }

    #[tokio::test]
    async fn revoked_refresh_clears_only_that_kind() {
        let s = store_with(Kind::WebApi, &token(0));
        s.save(Kind::Metadata, &token(0)).unwrap();
        let r = s.access(Kind::WebApi, false, 100, |_| async { Err(AuthError::revoked()) }).await;
        assert_eq!(r.unwrap_err().code, "revoked");
        assert_eq!(s.load(Kind::WebApi), None);
        assert!(s.load(Kind::Metadata).is_some());
    }

    #[tokio::test]
    async fn network_error_keeps_the_token() {
        let s = store_with(Kind::WebApi, &token(0));
        let r = s.access(Kind::WebApi, false, 100, |_| async { Err(AuthError::http("offline")) }).await;
        assert_eq!(r.unwrap_err().code, "http");
        assert!(s.load(Kind::WebApi).is_some());
    }

    #[tokio::test]
    async fn missing_token_is_not_signed_in() {
        let s = Tokens::new(Box::new(MemVault::default()));
        let r = s.access(Kind::WebApi, false, 0, |_| async { panic!() }).await;
        assert_eq!(r.unwrap_err().code, "not-signed-in");
    }

    #[test]
    fn token_response_rules() {
        let ok = r#"{"access_token":"A","expires_in":3600,"scope":"x y"}"#;
        let t = parse_token_response(200, ok, Some("old"), &[], 10).unwrap();
        assert_eq!((t.access.as_str(), t.refresh.as_str(), t.expires_at), ("A", "old", 3610));
        assert_eq!(t.scopes, ["x", "y"]);
        let no_scope = r#"{"access_token":"A","refresh_token":"N","expires_in":1}"#;
        let t = parse_token_response(200, no_scope, None, &["s".into()], 0).unwrap();
        assert_eq!((t.refresh.as_str(), t.scopes.clone()), ("N", vec!["s".to_string()]));
        assert_eq!(parse_token_response(200, no_scope.replace("\"refresh_token\":\"N\",", "").as_str(), None, &[], 0).unwrap_err().code, "no-refresh-token");
        assert_eq!(parse_token_response(400, r#"{"error":"invalid_grant"}"#, None, &[], 0).unwrap_err().code, "revoked");
        assert_eq!(parse_token_response(500, "oops", None, &[], 0).unwrap_err().message, "Sign-in failed: token endpoint returned 500");
        assert_eq!(parse_token_response(200, "{}", None, &[], 0).unwrap_err().code, "http");
    }
}
