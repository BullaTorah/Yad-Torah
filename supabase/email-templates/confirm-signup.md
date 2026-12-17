# Confirm signup — paste into Supabase

**Dashboard:** Authentication → Email Templates → Confirm signup

## Subject

```
Confirm your Yad Torah account
```

## Body (HTML)

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Confirm your Yad Torah account</title>
</head>
<body style="margin:0;padding:0;background:#f5f2e9;font-family:Georgia,'Times New Roman',serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f2e9;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:440px;background:#ffffff;padding:32px 28px;">
          <tr>
            <td style="font-family:Arial,Helvetica,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#b7a674;padding-bottom:16px;">
              Yad Torah
            </td>
          </tr>
          <tr>
            <td style="font-family:Georgia,'Times New Roman',serif;font-size:22px;line-height:1.3;color:#111111;padding-bottom:12px;">
              Confirm your email
            </td>
          </tr>
          <tr>
            <td style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#555555;padding-bottom:24px;">
              Thanks for joining Yad Torah. Tap the button below to confirm your email and start reading.
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:28px;">
              <a href="{{ .ConfirmationURL }}"
                 style="display:inline-block;background:#111111;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:600;text-decoration:none;padding:12px 20px;">
                Confirm email
              </a>
            </td>
          </tr>
          <tr>
            <td style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.45;color:#888888;">
              If you didn’t create an account, you can ignore this message.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```
