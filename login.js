// login.js - RBL Bank Voice Bot Login Handler (Admin + Client)

// Credentials registry
const CREDENTIALS = [
    { username: 'admin',  password: 'ikontel@2026', role: 'admin'  },
    { username: 'rbl',    password: 'rbl@2026',     role: 'client' }
];

window.addEventListener('DOMContentLoaded', () => {
    // If already authenticated (any role), redirect to dashboard
    if (sessionStorage.getItem('userRole')) {
        window.location.href = 'disposition.html';
        return;
    }

    // Initialize icons
    if (window.lucide) lucide.createIcons();

    const usernameInput = document.getElementById('login-username');
    const passwordInput = document.getElementById('login-password');
    const submitBtn     = document.getElementById('btn-submit-login');
    const errorMsg      = document.getElementById('login-error-msg');

    usernameInput.focus();

    submitBtn.addEventListener('click', attemptLogin);

    usernameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') passwordInput.focus();
    });
    passwordInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') attemptLogin();
    });

    function attemptLogin() {
        const username = usernameInput.value.trim().toLowerCase();
        const password = passwordInput.value;

        // Clear previous errors
        errorMsg.textContent = '';
        usernameInput.classList.remove('error');
        passwordInput.classList.remove('error');

        // Match against credentials list
        const match = CREDENTIALS.find(c => c.username === username && c.password === password);

        if (match) {
            // Store role in sessionStorage
            sessionStorage.setItem('userRole', match.role);
            // Keep legacy isAdmin flag for backward compatibility
            sessionStorage.setItem('isAdmin', match.role === 'admin' ? 'true' : 'false');
            window.location.href = 'disposition.html';
        } else {
            errorMsg.textContent = 'Incorrect username or password. Please try again.';

            usernameInput.classList.add('error');
            passwordInput.classList.add('error');

            const card = document.querySelector('.lock-card');
            if (card) {
                card.style.animation = 'shake 0.35s ease';
                setTimeout(() => { card.style.animation = ''; }, 350);
            }

            passwordInput.value = '';
            passwordInput.focus();
        }
    }
});

// Shake + error field animation styles
const style = document.createElement('style');
style.innerHTML = `
    @keyframes shake {
        0%, 100% { transform: translateX(0); }
        20%       { transform: translateX(-8px); }
        40%       { transform: translateX(8px); }
        60%       { transform: translateX(-5px); }
        80%       { transform: translateX(5px); }
    }
    .input-field.error {
        border-color: var(--color-danger) !important;
        box-shadow: 0 0 12px rgba(239, 68, 68, 0.25) !important;
        background: rgba(239, 68, 68, 0.03) !important;
    }
`;
document.head.appendChild(style);
