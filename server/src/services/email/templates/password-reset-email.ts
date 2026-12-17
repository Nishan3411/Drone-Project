export function passwordResetEmail(input: { code: string; expiresMinutes: number }) {
  return {
    subject: "AI Rescue Command password reset",
    text: `Your AI Rescue Command password reset code is ${input.code}. It expires in ${input.expiresMinutes} minutes and can be used only once. If you did not request this reset, ignore this message.`,
    html: `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif"><h1>AI Rescue Command</h1><h2>Password Reset</h2><p>Your single-use password reset code is:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${input.code}</p><p>It expires in ${input.expiresMinutes} minutes. If you did not request this reset, ignore this message.</p></body></html>`,
  };
}
