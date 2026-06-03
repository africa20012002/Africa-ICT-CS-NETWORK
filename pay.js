// api/pay.js — PayHero STK Push Proxy
// Vercel Serverless Function (Node.js)
// FIXED: Proper phone validation, callback URL, and error handling

const PH_URL  = 'https://backend.payhero.co.ke/api/v2'
const PH_AUTH = 'Basic YVlPRnJRbWROVElQMmdFcXpDRFI6dXJIazlTTW9TcndZT0k4UXFZRUVzUlhmUmZ3TklsZ1RBejBnVGl5Rw=='
const PH_CH   = 8492

module.exports = async function handler(req, res) {
  // CORS headers - FIXED: Allow all domains
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')

  if (req.method === 'OPTIONS') return res.status(200).end()

  // ── POST — Initiate STK Push ─────────────────────────────
  if (req.method === 'POST') {
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
      const { amount, phone_number, provider, external_reference } = body

      if (!amount || !phone_number) {
        return res.status(400).json({ error: 'amount and phone_number required' })
      }

      // FIXED: Improved phone normalization
      let phone = String(phone_number).replace(/\D/g, '')
      
      // Handle various Kenya formats
      if (phone.startsWith('0') && phone.length === 10) phone = '254' + phone.slice(1)
      else if (phone.length === 9 && (phone.startsWith('7') || phone.startsWith('1'))) phone = '254' + phone
      else if (!phone.startsWith('254')) phone = '254' + phone
      
      // Validate final format
      if (!phone.startsWith('254') || phone.length !== 12) {
        return res.status(400).json({ error: 'Invalid phone. Use format: 07XXXXXXXX or +254XXXXXXXXX' })
      }

      // FIXED: Better reference and callback URL handling
      const ref = external_reference || `AICTN-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
      const protocol = req.headers['x-forwarded-proto'] || 'https'
      const host     = req.headers['host'] || 'africa-ictcs-api.vercel.app'
      
      const payload = {
        amount:             Math.round(Number(amount)),
        phone_number:       phone,
        channel_id:         PH_CH,
        provider:           provider || 'mpesa',
        external_reference: ref,
        callback_url:       `${protocol}://${host}/api/pay-callback`
      }

      console.log('STK Push Request:', { phone, amount: payload.amount, ref })

      const phRes = await fetch(`${PH_URL}/payments`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': PH_AUTH },
        body:    JSON.stringify(payload)
      })

      const data = await phRes.json()

      if (!phRes.ok) {
        console.error('PayHero error:', data)
        return res.status(phRes.status).json({
          error:   data.message || data.error || `PayHero error ${phRes.status}`,
          details: data
        })
      }

      return res.status(200).json({ 
        success: true, 
        reference: ref, 
        message: 'STK push sent — check your phone',
        data 
      })

    } catch (err) {
      console.error('Pay error:', err.message, err.stack)
      return res.status(500).json({ error: err.message || 'Payment initiation failed' })
    }
  }

  // ── GET — Check payment status ───────────────────────────
  if (req.method === 'GET') {
    const { reference } = req.query
    if (!reference) return res.status(400).json({ error: 'reference required' })
    try {
      const r = await fetch(
        `${PH_URL}/transaction-status?reference=${encodeURIComponent(reference)}`,
        { headers: { 'Authorization': PH_AUTH } }
      )
      const data = await r.json()
      return res.status(200).json(data)
    } catch (err) {
      console.error('Status check error:', err.message)
      return res.status(500).json({ error: err.message })
    }
  }

  return res.status(405).json({ error: 'Method not allowed' })
}
