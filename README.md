# RBL Bank Gold Loan — Voice Bot Analytics Dashboard

A secure, browser-based analytics portal for monitoring RBL Bank's Gold Loan AI Voice Bot call performance. Built with vanilla HTML, CSS, and JavaScript. Data is stored client-side in IndexedDB using SheetJS to parse Excel logs.

## 🔐 Login Credentials

| Role | Username | Password | Access |
|------|----------|----------|--------|
| Admin | `admin` | `ikontel@2026` | Dashboard + Upload Portal |
| Client | `rbl` | `rbl@2026` | Dashboard only |

## 🌐 Live Demo

Hosted on GitHub Pages: `https://<your-username>.github.io/<repo-name>/`

> Open `index.html` — you will be redirected to login automatically.

## 📁 File Structure

```
├── index.html          # Main dashboard
├── login.html          # Login page
├── upload.html         # Admin upload portal
├── app.js              # Dashboard controller & charts
├── db.js               # IndexedDB data layer (SheetJS parser)
├── login.js            # Authentication logic
├── upload.js           # File import logic
├── theme.js            # Dark/Light theme engine
├── style.css           # Full UI stylesheet (glassmorphism)
└── rbl_gold_data.xlsx  # Default call log dataset (rename your Excel file to this)
```

## 🚀 GitHub Pages Deployment

1. Push all files to a GitHub repository
2. Go to **Settings → Pages**
3. Set source to **Deploy from branch → `main` → `/ (root)`**
4. Your portal will be live at `https://<username>.github.io/<repo>/`

> ⚠️ **Important Data Setup Note**: Make sure you have renamed your default voice bot Excel file to `rbl_gold_data.xlsx` and placed it in the root of the repository before pushing to GitHub. If the file is missing or has a different name, the application will display a role-aware error card directing admins to manually upload the file.


## 📊 Features

- 📈 Real-time KPI cards (Total Calls, Connected, PTP, Avg Duration)
- 📉 ApexCharts: Hourly Activity, Outcome Distribution, Dispositions, Attempt Success Rate
- 🔍 Multi-filter: Date range, Call status, Attempt number, Disposition
- 📱 MDN masking / reveal toggle for privacy
- 🗂️ Paginated call records table (10 / 25 / 50 / 100 rows)
- 📋 Click-through detail drawer with call timeline & AI transcript
- 🌙 Dark / Light theme toggle
- 🔒 Role-based access (Admin + Client)
- 📤 Admin upload portal to replace the log dataset

## 🛠️ Tech Stack

- **Frontend**: HTML5, Vanilla CSS (Glassmorphism), JavaScript (ES6+)
- **Charts**: [ApexCharts](https://apexcharts.com/)
- **Excel Parser**: [SheetJS (xlsx)](https://sheetjs.com/)
- **Icons**: [Lucide](https://lucide.dev/)
- **Fonts**: Plus Jakarta Sans (Google Fonts)
- **Storage**: Browser IndexedDB

---

*Service Provider: [iKonTel](https://www.ikontel.com)*
