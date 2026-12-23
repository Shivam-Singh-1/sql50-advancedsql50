# QueryLab

[Open QueryLab](https://sql50-advancedsql50.pages.dev/) · Production deploys automatically from the main branch.

Practice all 100 problems from SQL 50 and Advanced SQL 50. Each question includes a schema, an example, a MySQL solution, and local test cases. The editor saves drafts, bookmarks, and progress in the current browser profile.

## Choose a version

| Goal | Open or use | SQL engine |
| --- | --- | --- |
| Practice on Windows x64 | Double-click `QueryLab.exe` | MySQL Community Server 8.4.13 |
| Deploy to Cloudflare Pages | Upload `QueryLab-Pages.zip` or the [QueryLab-Pages folder](QueryLab-Pages/) | SQLite WebAssembly with MySQL compatibility |
| Build the Windows app | [desktop](desktop/) | Rust with a bundled MySQL runtime |

The EXE and upload ZIP are local releases excluded from Git. If you cloned the source, deploy the Pages folder directly or follow the Windows build instructions below.

## Practice

1. Select **Start practicing** or **Resume practice**. Open **Problem List** to search by title or number.
2. Read the question and click **SQL Schema** for the sample setup. Write one query in the editor. The tables are already loaded.
3. Press **Ctrl + Enter** to run every case. Compare output and expected rows under **Result**. Use **Next failure** to navigate failed cases.
4. **Submit** records a local solve when all cases pass. For an official submission, use **Solve on LeetCode**. Some advanced problems require Premium.

Type two letters or press **Ctrl + Space** for SQL keyword, function, table, and column suggestions. Use **↑ / ↓** and **Tab** or **Enter** to accept, or **Esc** to dismiss. A space after a keyword capitalizes it. Brackets pair automatically and can wrap selected text.

Drag the dividers to resize the workspace. Double-click a divider to restore its default size. Select the QueryLab logo to return home.

| Difficulty | Problems | Cases per problem | Total |
| --- | ---: | ---: | ---: |
| Easy | 58 | 6 | 348 |
| Medium | 38 | 12 | 456 |
| Hard | 4 | 24 | 96 |
| **Total** | **100** | | **900** |

These are practice cases built from examples and additional edge cases. LeetCode's hidden tests are separate. Expected results were generated with MySQL. The bundled reference queries passed all 900 cases in both versions. Other queries may behave differently across engines, especially for collations, type conversions, date functions, and unsupported MySQL syntax.

## Cloudflare Pages

For Git deployments, connect [Shivam-Singh-1/sql50-advancedsql50](https://github.com/Shivam-Singh-1/sql50-advancedsql50) to a Cloudflare Pages project with the following settings.

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Framework | None |
| Root | Repository root |
| Build command | `node build-pages.mjs` |
| Output directory | `QueryLab-Pages` |

Enable automatic deployments for production. Pushes to other branches can generate preview deployments. The build updates the catalog and offline cache versions using the file contents. The Windows app and its dependencies stay outside the published directory.

For a separate manual deployment, use [Cloudflare Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) and select the supplied ZIP or the contents of `QueryLab-Pages/`. The deployment root must contain `index.html`, `_headers`, and `sql-wasm.wasm`. Keep the Windows files outside the upload. There is no backend, build step, database account, or API key to configure.

To preview locally, run this command from the project root with Python 3 installed.

```sh
python -m http.server 8080 --bind 127.0.0.1 --directory QueryLab-Pages
```

Open [the preview](http://127.0.0.1:8080/). Serve the site over localhost or HTTPS so the worker and offline cache can initialize. After a successful load and cache installation, the same browser can practice offline. LeetCode links still need internet.

The browser runs SQL.js in a worker with a fresh in-memory database per case. [mysql-compat.js](QueryLab-Pages/mysql-compat.js) translates supported syntax. [runner.js](QueryLab-Pages/runner.js) executes queries. Each case has a 2.5-second time limit and a 2,000-row output cap. The browser executes queries locally.

When editing the site, change the cache name in `QueryLab-Pages/sw.js` and update the asset list if files change. When the catalog changes, also change `data-version` in `QueryLab-Pages/index.html`. Recreate the ZIP from the files inside the folder so `index.html` stays at the archive root.

## Windows desktop

The standalone EXE opens [QueryLab on localhost](http://127.0.0.1:8740/). It requires Windows x64 and the Microsoft Visual C++ x64 runtime. No Docker or separate MySQL installation is needed.

The first launch extracts the private MySQL runtime to `%LOCALAPPDATA%\QueryLab\mysql-8.4.13` and initializes the fixtures. Allow about 500 MB free for setup. Wait for the ready message before running queries. MySQL uses Windows shared memory with networking disabled.

Use **Exit app** on the landing page to stop the local server and database. Closing a browser tab leaves the desktop server running until an hour of inactivity. Check `server.log` in the runtime folder if startup fails.

### Rebuild from source

Install Rust for Windows with the MSVC build tools. From the project root, run the following in PowerShell.

```powershell
cargo build --locked --release --manifest-path desktop/Cargo.toml
```

The new executable is `desktop/target/release/sqlbench.exe`. Close the running app before replacing `QueryLab.exe` with that file. The build embeds `desktop/mysql.zip`, `desktop/web/`, `desktop/setup.sql`, and `desktop/extra.sql`. Keep those inputs and `Cargo.lock` in Git.

## Data and privacy

The desktop and Pages sites use separate browser storage because their addresses differ. Progress does not sync across domains, devices, or profiles. Clearing site data removes saved work. The desktop runtime folder contains local database credentials and should stay outside the repository.

Both versions ship the same problem catalog. If you change a question or fixture, keep `desktop/web/problems.json` and `QueryLab-Pages/problems.json` in sync and update the desktop SQL fixtures as needed.

## Credits

- Exercises and solutions adapted from [Doocs LeetCode](https://github.com/doocs/leetcode/tree/main/solution), including reformatted descriptions, structured examples, additional tests, and derived fixtures. The adapted dataset is distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
- Study plans [SQL 50](https://leetcode.com/studyplan/top-sql-50/) and [Advanced SQL 50](https://leetcode.com/studyplan/premium-sql-50/). The advanced list was cross-checked against [leetlab11](https://github.com/leetlab11/Advanced-SQL-50).
- Bundled licenses for [CodeMirror](QueryLab-Pages/CodeMirror-LICENSE.txt), [Lucide](QueryLab-Pages/Lucide-LICENSE.txt), and [SQL.js](QueryLab-Pages/sqljs-LICENSE.txt).
- `desktop/mysql.zip` contains selected files from the [official MySQL Windows distribution](https://cdn.mysql.com/Downloads/MySQL-8.4/mysql-8.4.13-winx64.zip), including its license and README. [MySQL source archives](https://downloads.mysql.com/archives/community/) are available from Oracle.

QueryLab is independent of LeetCode.
### Format SQL

Click **Format SQL** or press **Alt + Shift + F** in the editor to format the entire query with four-space indentation and uppercase SQL keywords. **Ctrl + Z** undoes the change. Formatting runs locally and does not execute SQL. If the formatter cannot parse the query, it leaves the text untouched.

Both builds include a browser bundle of sql-formatter (MySQL dialect) and Nearley. See `formatter-LICENSE.txt` in each web folder for versions and licenses.
