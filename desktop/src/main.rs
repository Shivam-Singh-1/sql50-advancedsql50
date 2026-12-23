#![windows_subsystem = "windows"]
use serde_json::{json, Value};
use std::{
    env, fs,
    os::windows::process::CommandExt,
    path::PathBuf,
    sync::{Mutex, OnceLock},
};
use std::{
    io::{Read, Write},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use tiny_http::{Header, Method, Response, Server};
const HOME: &str = "127.0.0.1:8740";
static STATUS: Mutex<String> = Mutex::new(String::new());
static TOKEN: OnceLock<String> = OnceLock::new();
fn status(s: &str) {
    *STATUS.lock().unwrap() = s.into()
}
fn base() -> PathBuf {
    PathBuf::from(env::var_os("LOCALAPPDATA").unwrap())
        .join("QueryLab")
        .join("mysql-8.4.13")
}
fn cmd(exe: &str) -> Command {
    let mut c = Command::new(base().join("bin").join(exe));
    c.creation_flags(0x08000000)
        .current_dir(base())
        .arg("--no-defaults");
    c
}
fn token() -> &'static str {
    TOKEN.get_or_init(|| {
        let file = base().join("local.key");
        if let Ok(k) = fs::read_to_string(&file) {
            return k;
        }
        #[link(name = "ole32")]
        extern "system" {
            fn CoCreateGuid(g: *mut u128) -> i32;
        }
        let mut v = 0;
        assert_eq!(unsafe { CoCreateGuid(&mut v) }, 0);
        let k = format!("QL{v:032x}");
        fs::write(file, &k).unwrap();
        k
    })
}
fn memory() -> String {
    format!("--shared-memory-base-name={}", token())
}
fn daemon() -> Command {
    let mut c = cmd("mysqld.exe");
    c.arg(format!("--basedir={}", base().display()))
        .arg(format!("--datadir={}", base().join("data").display()))
        .args([
            "--skip-networking",
            "--shared-memory",
            "--mysqlx=OFF",
            "--skip-log-bin",
            "--performance-schema=OFF",
            "--innodb-buffer-pool-size=32M",
            "--innodb-redo-log-capacity=8M",
            "--innodb-flush-log-at-trx-commit=2",
            "--max-connections=8",
            "--secure-file-priv=NULL",
            "--console",
        ])
        .arg(memory());
    c
}
fn boot() -> Result<(), Box<dyn std::error::Error>> {
    let b = base();
    fs::create_dir_all(&b)?;
    if !b.join("extracted").exists() {
        status("Unpacking MySQL");
        let mut z = zip::ZipArchive::new(std::io::Cursor::new(
            include_bytes!("../mysql.zip").as_slice(),
        ))?;
        z.extract(&b)?;
        fs::write(b.join("extracted"), "8.4.13")?;
    }
    let log = || {
        fs::OpenOptions::new()
            .append(true)
            .create(true)
            .open(b.join("server.log"))
    };
    if !b.join("data/mysql.ibd").exists() {
        status("Preparing your local database");
        let exit = daemon()
            .arg("--initialize-insecure")
            .stderr(log()?)
            .status()?;
        if !exit.success() {
            return Err(format!("MySQL initialization failed ({exit}). Check server.log").into());
        }
    }
    status("Starting MySQL");
    if mysql("root", "SELECT 1;", 3).is_err() {
        let init = b.join("init.sql");
        fs::write(
            &init,
            format!(
                "ALTER USER 'root'@'localhost' IDENTIFIED BY '{}';\n",
                token()
            ),
        )?;
        let mut child = daemon()
            .arg(format!("--init-file={}", init.display()))
            .stderr(log()?)
            .spawn()?;
        for _ in 0..100 {
            thread::sleep(Duration::from_millis(300));
            if let Some(e) = child.try_wait()? {
                return Err(format!("MySQL stopped ({e}). Check server.log").into());
            }
            if mysql("root", "SELECT 1;", 4).is_ok() {
                break;
            }
        }
    }
    if mysql("student", "SELECT * FROM q1225c2.Succeeded;", 4).is_err() {
        status("Loading sample data");
        mysql("root", include_str!("../setup.sql"), 180)?;
    }
    mysql("student", "SELECT * FROM q1225c2.Succeeded;", 5)?;
    if mysql("student", "SELECT * FROM qlab900.complete_set;", 4).is_err() {
        status("Preparing 900 test cases");
        mysql("root", include_str!("../extra.sql"), 420)?;
        mysql("root","CREATE DATABASE IF NOT EXISTS qlab900; CREATE TABLE IF NOT EXISTS qlab900.complete_set(version INT);",6)?;
    }
    status("Ready");
    Ok(())
}
fn browser() {
    let _ = Command::new("rundll32.exe")
        .creation_flags(0x08000000)
        .args(["url.dll,FileProtocolHandler", "http://127.0.0.1:8740/"])
        .spawn();
}
fn mysql(user: &str, script: &str, limit: u64) -> Result<String, String> {
    let mut command = cmd("mysql.exe");
    if user == "root" {
        command.env("MYSQL_PWD", token());
    } else {
        command.env_remove("MYSQL_PWD");
    }
    let mut child = command
        .arg("--protocol=MEMORY")
        .arg(memory())
        .args([
            "--binary-mode",
            "--local-infile=0",
            "--default-character-set=utf8mb4",
            "-B",
            "-u",
            user,
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut input = child.stdin.take().unwrap();
    let bytes = script.as_bytes().to_vec();
    thread::spawn(move || {
        let _ = input.write_all(&bytes);
    });
    let stdout = child.stdout.take().unwrap();
    let reader = thread::spawn(move || {
        let mut buf = vec![];
        let _ = stdout.take(1500000).read_to_end(&mut buf);
        buf
    });
    let start = Instant::now();
    loop {
        if child.try_wait().unwrap().is_some() {
            break;
        }
        if start.elapsed() > Duration::from_secs(limit) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Time limit exceeded".into());
        }
        thread::sleep(Duration::from_millis(10));
    }
    let result = child.wait_with_output().unwrap();
    if !result.status.success() {
        return Err(String::from_utf8_lossy(&result.stderr).into_owned());
    }
    let data = reader.join().unwrap();
    if data.len() >= 1500000 {
        return Err("Output limit exceeded".into());
    }
    Ok(String::from_utf8_lossy(&data).into_owned())
}
fn run(v: Value, db: &Value) -> Result<Value, String> {
    let id = v["id"].as_u64().ok_or("Invalid question")?;
    let count = db
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == id)
        .and_then(|p| p["cases"].as_array())
        .ok_or("Unknown question")?
        .len();
    let sql = v["sql"]
        .as_str()
        .unwrap_or("")
        .trim()
        .trim_end_matches(';')
        .trim();
    let code = sql
        .lines()
        .filter(|l| !l.trim().starts_with("--") && !l.trim().starts_with('#'))
        .collect::<Vec<_>>()
        .join("\n");
    let key = code
        .trim_start_matches(|c: char| c.is_whitespace() || c == '(')
        .split(|c: char| !c.is_alphabetic())
        .next()
        .unwrap_or("")
        .to_uppercase();
    if sql.contains(';')
        || sql.contains("/*!")
        || sql.contains('\0')
        || !(matches!(key.as_str(), "SELECT" | "WITH") || id == 196 && key == "DELETE")
    {
        return Err(
            "Query error: enter one SELECT or WITH statement. DELETE is available for #196.".into(),
        );
    }
    let mut s =
        "SET sql_mode='STRICT_TRANS_TABLES',max_execution_time=2500,sql_select_limit=2000;\n"
            .to_string();
    for j in 0..count {
        s += &format!("USE q{id}c{j};START TRANSACTION;SET @started=NOW(6);\n{sql}\n;\n");
        if id == 196 {
            s += "SELECT * FROM Person;\n"
        }
        s += "SELECT TIMESTAMPDIFF(MICROSECOND,@started,NOW(6)) AS __bench_duration__;ROLLBACK;\n";
    }
    let raw = mysql("student", &s, 10 + count as u64)?;
    let mut lines = raw.lines();
    let mut out = vec![];
    for _ in 0..count {
        let mut rows = vec![];
        for l in lines.by_ref() {
            if l == "__bench_duration__" {
                break;
            }
            rows.push(l.split('\t').collect::<Vec<_>>());
        }
        let us = lines
            .next()
            .and_then(|s| s.parse::<f64>().ok())
            .ok_or("Unexpected MySQL response")?;
        out.push(json!({"rows":rows,"ms":us/1000.}));
    }
    Ok(json!(out))
}
fn main() {
    let Ok(server) = Server::http(HOME) else {
        browser();
        return;
    };
    let db: Value = serde_json::from_str(include_str!("../web/problems.json")).unwrap();
    let file = include_str!("../web/problems.json");
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    use std::hash::{Hash, Hasher};
    file.hash(&mut hash);
    let index =
        include_str!("../web/index.html").replace("CATALOG_VERSION", &hash.finish().to_string());
    thread::spawn(|| {
        if let Err(e) = boot() {
            status(&format!("Error: {e}"));
        }
    });
    browser();
    let mut last = Instant::now();
    loop {
        let Ok(Some(mut r)) = server.recv_timeout(Duration::from_secs(30)) else {
            if last.elapsed() > Duration::from_secs(3600) {
                break;
            }
            continue;
        };
        let host = r
            .headers()
            .iter()
            .any(|h| h.field.equiv("Host") && h.value.as_str() == HOME);
        if !host {
            let _ = r.respond(Response::empty(403));
            continue;
        }
        last = Instant::now();
        if r.url() == "/quit"
            && r.method() == &Method::Post
            && r.headers()
                .iter()
                .any(|h| h.field.equiv("Origin") && h.value.as_str() == "http://127.0.0.1:8740")
            && STATUS.lock().unwrap().as_str() == "Ready"
        {
            let _ = r.respond(Response::from_string("Closed"));
            break;
        }
        let (mime, body) = match r.url() {
            "/status" => (
                "application/json",
                json!({"state":STATUS.lock().unwrap().clone()}).to_string(),
            ),
            "/" => ("text/html", index.clone()),
            "/editor-tools.js" => (
                "text/javascript",
                include_str!("../web/editor-tools.js").into(),
            ),
            "/formatter.js" => (
                "text/javascript",
                include_str!("../web/formatter.js").into(),
            ),
            "/app.js" => ("text/javascript", include_str!("../web/app.js").into()),
            "/style.css" => ("text/css", include_str!("../web/style.css").into()),
            "/codemirror.css" => ("text/css", include_str!("../web/codemirror.css").into()),
            "/codemirror.js" => (
                "text/javascript",
                include_str!("../web/codemirror.js").into(),
            ),
            "/sql.js" => ("text/javascript", include_str!("../web/sql.js").into()),
            "/problems.json" => ("application/json", file.into()),
            "/run"
                if r.method() == &Method::Post
                    && r.headers().iter().any(|h| {
                        h.field.equiv("Origin") && h.value.as_str() == "http://127.0.0.1:8740"
                    }) =>
            {
                let mut s = String::new();
                let _ = r.as_reader().take(32000).read_to_string(&mut s);
                (
                    "application/json",
                    run(serde_json::from_str(&s).unwrap_or(Value::Null), &db)
                        .unwrap_or_else(|e| json!({"error":e}))
                        .to_string(),
                )
            }
            _ => {
                let _ = r.respond(Response::empty(404));
                continue;
            }
        };
        let _ = r.respond(
            Response::from_string(body)
                .with_header(
                    Header::from_bytes("Content-Type", format!("{mime}; charset=utf-8")).unwrap(),
                )
                .with_header(Header::from_bytes("Cache-Control", "no-cache").unwrap()),
        );
    }
    let _ = mysql("root", "SHUTDOWN;", 8);
}
