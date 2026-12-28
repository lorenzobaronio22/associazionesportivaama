import { describe, expect, it } from "vite-plus/test";
import { RESET_TOKEN_MINUTES, resetPasswordEmail } from "./email-templates";

const RESET_URL =
  "https://iam.example.com/api/auth/reset-password/tok_123?callbackURL=https%3A%2F%2Fiam.example.com%2Freimposta-password";

describe("resetPasswordEmail", () => {
  it("uses the Italian subject", () => {
    const content = resetPasswordEmail(RESET_URL);
    expect(content.subject).toBe("Reimposta la password di Gest");
    expect(content.text).toContain("account Gest");
    expect(content.html).toContain("<strong>Gest</strong>");
  });

  it("quotes the generated link unchanged in the plain-text body", () => {
    expect(resetPasswordEmail(RESET_URL).text).toContain(RESET_URL);
  });

  it("says the link expires in an hour by default", () => {
    expect(resetPasswordEmail(RESET_URL).text).toContain("Il link scade tra un'ora");
    expect(RESET_TOKEN_MINUTES).toBe(60);
  });

  it("follows a custom lifetime", () => {
    expect(resetPasswordEmail(RESET_URL, 30).text).toContain("Il link scade tra 30 minuti");
  });

  it("escapes the link for an href attribute", () => {
    const url = "https://iam.example.com/reset?token=abc&callbackURL=x";

    expect(resetPasswordEmail(url).html).toContain("token=abc&amp;callbackURL=x");
    expect(resetPasswordEmail(url).html).not.toContain("token=abc&callbackURL=x");
    expect(resetPasswordEmail("https://iam.example.com/?a=<script>").html).toContain("&lt;script&gt;");
  });
});
