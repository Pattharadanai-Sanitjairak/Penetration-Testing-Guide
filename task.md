Build a penetration testing test-case reference library split into two parts: a read-only static site hosted on GitHub Pages, and a local-only management web app that runs on my machine.

### Constraints
- Accessible anywhere with internet, zero hosting cost, and hosted on GitHub Pages.
- Pure reference test cases only (no real customer data or actual vulnerability findings).
- All create/edit/delete operations happen in the local web app only. Any update must commit/push to GitHub to trigger a GitHub Actions workflow that rebuilds and redeploys GitHub Pages.

### Hierarchy & ID Format
- Support adding multiple engagement types.
- Each engagement type has an "About This" section (treated as category 0) plus custom categories.
- Each category contains test cases.
- Test case ID format: `XXXX-YYYY-1234`
  - `XXXX` = customizable engagement code
  - `YYYY` = customizable category code
  - `1234` = auto-incrementing running number per category

### GitHub Pages Frontend (Read-Only)
- Clean, easy-to-navigate developer-docs style layout.
- Top navigation bar with an engagement dropdown selector and a search bar.
- Index / landing page with a large prominent search bar and an overview of engagements and test cases.
- Sidebar for navigating engagements, "About This" (category 0), categories, and test cases.
- Footer with copyright and my name.

### Local Management Web App (No Login)
- Runs strictly on `localhost` with no login required.
- Uses a gitignored config file holding the settings needed to update GitHub (repo details, local path, fine-grained GitHub token or git push configuration) plus DeepSeek AI settings (API key, base URL `https://api.deepseek.com`, and configurable model ID).
- Full CRUD for:
  - **Engagements:** name, customizable code (`XXXX`), and a Markdown editor for description / "About This".
  - **Categories:** name, customizable code (`YYYY`), and a Markdown editor for description.
  - **Test cases** (auto-running ID `XXXX-YYYY-1234`):
    - **Test Objectives:** Markdown editor.
    - **How to Test:** Markdown editor.
    - **References:** structured dynamic form with Title, URL, Author, and Date (easy add/remove rows).
- **DeepSeek AI Review Workflow (Every Management Page):**
  - Include an "AI Check & Review" button on each navigation page in the local management app (engagement editor, category editor, and test-case editor).
  - Clicking it sends the current draft content to the DeepSeek Chat Completions API (`POST /chat/completions`) to check clarity, accuracy, formatting, missing steps, and reference quality.
  - Display the review notes alongside a clear diff/preview of any proposed AI edits.
  - Provide **Approve** (applies the AI-suggested changes into the form/draft) and **Cancel** (discards the AI changes and keeps the current draft untouched).
- Trigger GitHub sync (commit/push or API update) on approved saves so GitHub Actions updates the live Pages site.


For markdown editor, ensure i can view the render in real-time during managing test case. It would be better if it can mirror what will look like in GitHub page so i can know the update immediately, no need to wait for Github during workflow.