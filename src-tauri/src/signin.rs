//! Browser sign-in with PKCE and a one-shot listener on 127.0.0.1:8989 (same flow as the Linux
//! app's electron/signIn.ts). The token goes straight into Credential Manager; the page gets
//! the public part.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine as _;
use rand::distr::{Alphanumeric, SampleString as _};
use sha2::{Digest as _, Sha256};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt as _;
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::TcpStream;
use tokio::sync::Notify;
use tokio::task::JoinSet;

use crate::tokens::{check_client_id, token_request, AuthError, Kind, PublicToken, Tokens};

pub const AUTHORIZE_URL: &str = "https://accounts.spotify.com/authorize";
pub const REDIRECT_PORT: u16 = 8989;
const TIMEOUT: Duration = Duration::from_secs(180);
/// How long a connection may stay silent. Browsers open spare ones that never send anything.
const SILENT: Duration = Duration::from_secs(5);
const APP_NAME: &str = "LightSound";

pub struct Pkce {
    pub verifier: String,
    pub challenge: String,
}

pub fn pkce_from_verifier(verifier: &str) -> Pkce {
    Pkce {
        verifier: verifier.to_string(),
        challenge: base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())),
    }
}

pub fn random_string(len: usize) -> String {
    Alphanumeric.sample_string(&mut rand::rng(), len)
}

pub fn authorize_url(client_id: &str, redirect: &str, scopes: &[String], challenge: &str, state: &str) -> String {
    let mut url = url::Url::parse(AUTHORIZE_URL).expect("static url");
    url.query_pairs_mut()
        .append_pair("client_id", client_id)
        .append_pair("response_type", "code")
        .append_pair("redirect_uri", redirect)
        .append_pair("code_challenge_method", "S256")
        .append_pair("code_challenge", challenge)
        .append_pair("scope", &scopes.join(" "))
        .append_pair("state", state);
    url.into()
}

/// Extracts the authorization code from the redirect's request target (path and query).
pub fn parse_callback(target: &str, expected_state: &str) -> Result<String, AuthError> {
    let url = url::Url::parse("http://localhost")
        .and_then(|base| base.join(target))
        .map_err(AuthError::http)?;
    let get = |k: &str| url.query_pairs().find(|(key, _)| key == k).map(|(_, v)| v.into_owned());
    if get("state").as_deref() != Some(expected_state) {
        return Err(AuthError::state_mismatch());
    }
    if let Some(err) = get("error") {
        return Err(AuthError::denied(&err));
    }
    get("code").ok_or_else(|| AuthError::http("no code in redirect"))
}

fn esc(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            '&' | '<' | '>' | '"' | '\'' => format!("&#{};", c as u32),
            _ => c.to_string(),
        })
        .collect()
}

fn page(result: &Result<String, AuthError>) -> String {
    let body = match result {
        Ok(_) => format!("<h2>Signed in.</h2><p>You can close this tab and return to {APP_NAME}.</p>"),
        Err(e) => format!("<h2>Sign-in failed</h2><p>{}</p>", esc(&e.message)),
    };
    format!("<html><body style=\"font-family:sans-serif\">{body}</body></html>")
}

/// The request target of a connection's first line; None when it closes or stays silent.
async fn request_target(stream: &mut TcpStream) -> Option<String> {
    let mut buf = Vec::new();
    let mut part = [0u8; 2048];
    while !buf.contains(&b'\n') && buf.len() < 8192 {
        match stream.read(&mut part).await {
            Ok(n) if n > 0 => buf.extend_from_slice(&part[..n]),
            _ => return None,
        }
    }
    let text = String::from_utf8_lossy(&buf);
    Some(text.lines().next()?.split_whitespace().nth(1).unwrap_or("").to_string())
}

/// Serves one connection. Some(result) when it was Spotify's redirect.
async fn answer(mut stream: TcpStream, path: &str, state: &str) -> Option<Result<String, AuthError>> {
    let target = tokio::time::timeout(SILENT, request_target(&mut stream)).await.ok()??;
    if !target.split('?').next().unwrap_or("").starts_with(path) {
        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
        return None;
    }
    let result = parse_callback(&target, state);
    let body = page(&result);
    let head = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes()).await;
    let _ = stream.write_all(body.as_bytes()).await;
    let _ = stream.shutdown().await;
    Some(result)
}

/// Listens on 127.0.0.1:`port` until the browser comes back to `path` with a code, `cancel`
/// is notified, or `timeout` passes. `on_listening` runs once the port is bound, so the
/// browser opens only when the redirect can land. The port is free again on return.
pub async fn wait_for_code(
    port: u16,
    path: &str,
    state: &str,
    timeout: Duration,
    cancel: &Notify,
    on_listening: impl FnOnce(),
) -> Result<String, AuthError> {
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port))
        .await
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::AddrInUse | std::io::ErrorKind::PermissionDenied => AuthError::port_in_use(port),
            _ => AuthError::http(e),
        })?;
    on_listening();
    // Each connection gets its own task, so a silent one doesn't keep the answer waiting.
    let accept = async {
        let mut open = JoinSet::new();
        loop {
            tokio::select! {
                conn = listener.accept() => {
                    let (stream, _) = conn.map_err(AuthError::http)?;
                    let (path, state) = (path.to_string(), state.to_string());
                    open.spawn(async move { answer(stream, &path, &state).await });
                }
                Some(done) = open.join_next() => {
                    if let Ok(Some(result)) = done {
                        return result;
                    }
                }
            }
        }
    };
    tokio::select! {
        r = tokio::time::timeout(timeout, accept) => r.map_err(|_| AuthError::timeout())?,
        _ = cancel.notified() => Err(AuthError::cancelled()),
    }
}

/// One sign-in at a time. Starting a new one cancels the old one and waits for its listener to
/// let go of the port, so clicking "Sign in" twice works instead of reporting a busy port.
#[derive(Default)]
pub struct SignIn {
    current: Mutex<Option<Arc<Notify>>>,
    port: tokio::sync::Mutex<()>,
}

impl SignIn {
    pub fn begin(&self) -> Arc<Notify> {
        let mine = Arc::new(Notify::new());
        if let Some(old) = self.current.lock().unwrap().replace(mine.clone()) {
            // notify_one keeps a permit, so this lands even if the old one isn't waiting yet.
            old.notify_one();
        }
        mine
    }

    pub fn cancel(&self) {
        if let Some(cur) = self.current.lock().unwrap().take() {
            cur.notify_one();
        }
    }

    fn end(&self, mine: &Arc<Notify>) {
        let mut cur = self.current.lock().unwrap();
        if cur.as_ref().is_some_and(|c| Arc::ptr_eq(c, mine)) {
            *cur = None;
        }
    }

    pub async fn listen(
        &self,
        cancel: &Arc<Notify>,
        port: u16,
        path: &str,
        state: &str,
        timeout: Duration,
        on_listening: impl FnOnce(),
    ) -> Result<String, AuthError> {
        let r = {
            let _port = self.port.lock().await;
            wait_for_code(port, path, state, timeout, cancel, on_listening).await
        };
        self.end(cancel);
        r
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn sign_in(
    app: AppHandle,
    signin: State<'_, SignIn>,
    tokens: State<'_, Tokens>,
    kind: String,
    client_id: String,
    scopes: Vec<String>,
    redirect_path: String,
) -> Result<PublicToken, AuthError> {
    let kind = Kind::parse(&kind)?;
    check_client_id(&client_id)?;
    if redirect_path != "/callback" && redirect_path != "/login" {
        return Err(AuthError::invalid("redirect path"));
    }
    let redirect = format!("http://127.0.0.1:{REDIRECT_PORT}{redirect_path}");
    let pkce = pkce_from_verifier(&random_string(64));
    let state = random_string(16);
    let url = authorize_url(&client_id, &redirect, &scopes, &pkce.challenge, &state);
    let cancel = signin.begin();
    let code = signin
        .listen(&cancel, REDIRECT_PORT, &redirect_path, &state, TIMEOUT, || {
            if app.opener().open_url(&url, None::<&str>).is_err() {
                eprintln!("could not open the browser for sign-in");
            }
        })
        .await?;
    let token = token_request(
        &[
            ("grant_type", "authorization_code"),
            ("code", &code),
            ("redirect_uri", &redirect),
            ("client_id", &client_id),
            ("code_verifier", &pkce.verifier),
        ],
        None,
        &[],
    )
    .await?;
    tokens.save(kind, &token)?;
    Ok(PublicToken::from(&token))
}

#[tauri::command]
pub fn sign_in_cancel(signin: State<'_, SignIn>) {
    signin.cancel();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn free_port() -> u16 {
        std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port()
    }

    async fn get(port: u16, path: &str) -> String {
        let mut s = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        s.write_all(format!("GET {path} HTTP/1.1\r\nHost: x\r\n\r\n").as_bytes()).await.unwrap();
        let mut buf = Vec::new();
        let _ = s.read_to_end(&mut buf).await;
        String::from_utf8_lossy(&buf).into_owned()
    }

    #[test]
    fn pkce_rfc7636_vector() {
        let p = pkce_from_verifier("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk");
        assert_eq!(p.challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    #[test]
    fn random_string_is_alphanumeric() {
        let s = random_string(64);
        assert_eq!(s.len(), 64);
        assert!(s.chars().all(|c| c.is_ascii_alphanumeric()));
    }

    #[test]
    fn authorize_url_has_params() {
        let url = authorize_url("cid", "http://127.0.0.1:8989/callback", &["a".into(), "b".into()], "chal", "xyz");
        assert!(url.starts_with("https://accounts.spotify.com/authorize?"));
        for part in ["client_id=cid", "response_type=code", "code_challenge_method=S256", "code_challenge=chal", "state=xyz"] {
            assert!(url.contains(part), "{part}");
        }
        assert!(url.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A8989%2Fcallback"));
        assert!(url.contains("scope=a+b"));
    }

    #[test]
    fn redirect_parse_rejects_wrong_state() {
        let err = parse_callback("/callback?code=C1&state=bad", "xyz").unwrap_err();
        assert_eq!(err.code, "state-mismatch");
        assert_eq!(parse_callback("/callback?code=C1", "xyz").unwrap_err().code, "state-mismatch");
    }

    #[test]
    fn redirect_parse_reads_code_and_denial() {
        assert_eq!(parse_callback("/callback?code=C1&state=xyz", "xyz").unwrap(), "C1");
        let err = parse_callback("/login?error=access_denied&state=xyz", "xyz").unwrap_err();
        assert_eq!(err.message, "Spotify sign-in was cancelled (access_denied).");
        assert_eq!(parse_callback("/callback?state=xyz", "xyz").unwrap_err().code, "http");
    }

    #[test]
    fn failure_page_escapes_the_message() {
        let html = page(&Err(AuthError::denied("<script>")));
        assert!(html.contains("&#60;script&#62;"));
        assert!(!html.contains("<script>"));
    }

    #[tokio::test]
    async fn port_in_use_reported() {
        let busy = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = busy.local_addr().unwrap().port();
        let err = wait_for_code(port, "/callback", "s", Duration::from_secs(1), &Notify::new(), || {}).await.unwrap_err();
        assert_eq!(err.message, format!("Port {port} is in use by another program. Close it and try again."));
    }

    #[tokio::test]
    async fn ignores_other_paths_and_returns_code() {
        let port = free_port();
        let (tx, rx) = tokio::sync::oneshot::channel();
        let waiter = tokio::spawn(async move {
            wait_for_code(port, "/callback", "st", Duration::from_secs(5), &Notify::new(), || tx.send(()).unwrap()).await
        });
        rx.await.unwrap();
        assert!(get(port, "/favicon.ico").await.starts_with("HTTP/1.1 404"));
        assert!(get(port, "/callback?code=XYZ&state=st").await.contains("Signed in."));
        assert_eq!(waiter.await.unwrap().unwrap(), "XYZ");
    }

    #[tokio::test]
    async fn a_silent_connection_does_not_block_the_answer() {
        let port = free_port();
        let (tx, rx) = tokio::sync::oneshot::channel();
        let waiter = tokio::spawn(async move {
            wait_for_code(port, "/callback", "st", Duration::from_secs(3), &Notify::new(), || tx.send(()).unwrap()).await
        });
        rx.await.unwrap();
        let silent = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(get(port, "/callback?code=XYZ&state=st").await.contains("Signed in."));
        assert_eq!(waiter.await.unwrap().unwrap(), "XYZ");
        drop(silent);
    }

    #[tokio::test]
    async fn a_request_in_pieces_is_read_to_the_end_of_its_first_line() {
        let port = free_port();
        let (tx, rx) = tokio::sync::oneshot::channel();
        let waiter = tokio::spawn(async move {
            wait_for_code(port, "/callback", "st", Duration::from_secs(3), &Notify::new(), || tx.send(()).unwrap()).await
        });
        rx.await.unwrap();
        let mut s = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        s.write_all(b"GET /callback?code=XY").await.unwrap();
        s.flush().await.unwrap();
        tokio::time::sleep(Duration::from_millis(50)).await;
        s.write_all(b"Z&state=st HTTP/1.1\r\n\r\n").await.unwrap();
        assert_eq!(waiter.await.unwrap().unwrap(), "XYZ");
    }

    #[tokio::test]
    async fn timeout_frees_the_port() {
        let port = free_port();
        let err = wait_for_code(port, "/callback", "s", Duration::from_millis(50), &Notify::new(), || {}).await.unwrap_err();
        assert_eq!(err.code, "timeout");
        assert!(std::net::TcpListener::bind(("127.0.0.1", port)).is_ok());
    }

    #[tokio::test]
    async fn second_sign_in_cancels_first() {
        let port = free_port();
        let s = Arc::new(SignIn::default());

        let (a_up, a_bound) = tokio::sync::oneshot::channel();
        let a_cancel = s.begin();
        let s1 = s.clone();
        let a = tokio::spawn(async move {
            s1.listen(&a_cancel, port, "/callback", "a", Duration::from_secs(30), || a_up.send(()).unwrap()).await
        });
        a_bound.await.unwrap();

        let (b_up, b_bound) = tokio::sync::oneshot::channel();
        let b_cancel = s.begin();
        let s2 = s.clone();
        let b = tokio::spawn(async move {
            s2.listen(&b_cancel, port, "/callback", "b", Duration::from_secs(30), || b_up.send(()).unwrap()).await
        });

        assert_eq!(a.await.unwrap().unwrap_err().code, "cancelled");
        b_bound.await.expect("second sign-in should bind the port");
        assert!(get(port, "/callback?code=B&state=b").await.contains("Signed in."));
        assert_eq!(b.await.unwrap().unwrap(), "B");
        assert!(s.current.lock().unwrap().is_none());
    }

    #[tokio::test]
    async fn cancel_before_listening_still_cancels() {
        let s = SignIn::default();
        let mine = s.begin();
        s.cancel();
        let err = s.listen(&mine, free_port(), "/callback", "x", Duration::from_secs(30), || {}).await.unwrap_err();
        assert_eq!(err.code, "cancelled");
    }
}
