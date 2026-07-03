// theme.js - Shared Light/Dark Theme Engine
(function () {
    // Read theme from localStorage or default to dark
    const storedTheme = localStorage.getItem('theme') || 'dark';
    
    // Apply theme class to documentElement immediately to prevent "flash" of dark mode
    if (storedTheme === 'light') {
        document.documentElement.classList.add('light-theme');
    } else {
        document.documentElement.classList.remove('light-theme');
    }
})();

// DOM-dependent theme operations
window.addEventListener('DOMContentLoaded', () => {
    updateThemeToggleUI();
    
    // Bind all theme toggles found on the page (supports multiple pages)
    const toggleButtons = document.querySelectorAll('.btn-theme-toggle');
    toggleButtons.forEach(btn => {
        btn.addEventListener('click', toggleTheme);
    });
});

/**
 * Toggle between light and dark themes
 */
function toggleTheme() {
    const isLight = document.documentElement.classList.contains('light-theme');
    const newTheme = isLight ? 'dark' : 'light';
    
    if (newTheme === 'light') {
        document.documentElement.classList.add('light-theme');
    } else {
        document.documentElement.classList.remove('light-theme');
    }
    
    localStorage.setItem('theme', newTheme);
    updateThemeToggleUI();
    
    // Dispatch custom event so pages can update ApexCharts mode dynamically
    window.dispatchEvent(new CustomEvent('theme-changed', { detail: { theme: newTheme } }));
    console.log(`Theme toggled to: ${newTheme}`);
}

/**
 * Update all theme switch icons on the page
 */
function updateThemeToggleUI() {
    const isLight = document.documentElement.classList.contains('light-theme');
    const toggleButtons = document.querySelectorAll('.btn-theme-toggle');
    
    toggleButtons.forEach(btn => {
        // Find icon inside button
        const icon = btn.querySelector('i');
        if (icon) {
            if (isLight) {
                // In light mode, show moon icon to switch to dark
                icon.setAttribute('data-lucide', 'moon');
                btn.setAttribute('title', 'Switch to Dark Mode');
            } else {
                // In dark mode, show sun icon to switch to light
                icon.setAttribute('data-lucide', 'sun');
                btn.setAttribute('title', 'Switch to Light Mode');
            }
        }
    });
    
    // Refresh icons
    if (window.lucide) {
        lucide.createIcons();
    }
}
