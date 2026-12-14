// Sends a login OTP by SMS (Fast2SMS DLT template, same as the main app login).
// Used by the Public Representative app login (routes/rep.js).
//
// Returns { ok, status, body } so the route can answer the app as is.
const axios = require('axios');
const { takeSmsSlot, smsCooldown } = require('./otpRateLimit');

const sendOtpSms = async (phone10, otp, req) => {
  const limitMsg = takeSmsSlot(phone10, req);
  if (limitMsg) return { ok: false, status: 429, body: { msg: limitMsg, cooldown: smsCooldown(phone10) } };

  const key = process.env.FAST2SMS_API_KEY;
  if (!key) {
    console.warn('Fast2SMS API key missing. Rep OTP (dev):', otp);
    return { ok: true, status: 200, body: { cooldown: smsCooldown(phone10), msg: 'OTP sent', dev_otp: otp } };
  }

  try {
    const response = await axios.post(
      'https://www.fast2sms.com/dev/bulkV2',
      { route: 'dlt', sender_id: 'ANTHLP', message: '225661', variables_values: String(otp), flash: 0, numbers: phone10 },
      { headers: { authorization: key } }
    );
    if (response.data && response.data.return === false) {
      console.warn('Fast2SMS returned false for rep OTP:', response.data);
      return { ok: false, status: 502, body: { msg: 'Could not send the OTP right now. Please try again.' } };
    }
    return { ok: true, status: 200, body: { cooldown: smsCooldown(phone10), msg: 'OTP sent to your mobile number' } };
  } catch (err) {
    console.error('Fast2SMS error for rep OTP:', err.message);
    return { ok: false, status: 502, body: { msg: 'Could not send the OTP right now. Please try again.' } };
  }
};

module.exports = { sendOtpSms };
