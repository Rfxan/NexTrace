// Runs before the page is drawn, so dark mode never flashes white.
try {
  if (localStorage.getItem('nextrace-theme') === 'dark') document.documentElement.classList.add('dark')
} catch { /* storage may be blocked */ }
