// Only non-sensitive branch and workspace preferences are writable by the browser.
export function setPreferenceCookie(name: string, value: string, maxAge: number) {
  if (!/^gymapra_(last_gym_id|branch_[a-zA-Z0-9_-]+)$/.test(name)) return;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
}
