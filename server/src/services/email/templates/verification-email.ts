const HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (character) => HTML_ENTITIES[character]!);

export function verificationEmail(input: {
  displayName?: string | undefined;
  verificationUrl: string;
  expiresMinutes: number;
}) {
  const subject = "Verify your AeroGuard account";
  const text = `Hello ${input.displayName ?? "there"},\n\nYour AeroGuard account has been created by an administrator.\n\nVerify your email address by opening this secure link:\n\n${input.verificationUrl}\n\nThis link expires in ${input.expiresMinutes} minutes and can be used only once.\n\nIf you did not expect this account, contact the system administrator.\n\nAeroGuard`;
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#07111f;color:#eaf6ff;font-family:Arial,sans-serif">
    <div style="max-width:600px;margin:0 auto;padding:40px 24px">
      <div style="background:#142235;border:1px solid #1b7892;border-radius:12px;padding:32px">
        <h1 style="margin:0 0 8px;color:#22d3ee;font-size:26px">AeroGuard</h1>
        <p style="margin:0 0 24px;color:#9db8d3">Account Verification</p>
        <p>Hello ${escapeHtml(input.displayName ?? "there")},</p>
        <p>Your account has been created by an administrator. Please verify your email address to continue.</p>
        <p style="margin:28px 0"><a href="${escapeHtml(input.verificationUrl)}" style="display:inline-block;background:#22d3ee;color:#07111f;text-decoration:none;font-weight:bold;padding:13px 20px;border-radius:6px">Verify email address</a></p>
        <p style="color:#9db8d3;font-size:14px">This secure link expires in ${input.expiresMinutes} minutes and can be used only once.</p>
        <p style="color:#9db8d3;font-size:14px">If you did not expect this account, contact the system administrator.</p>
      </div>
    </div>
  </body>
</html>`;
  return { subject, text, html };
}
