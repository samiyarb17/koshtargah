import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    const { username, password } = await request.json();
    const cleanUsername = String(username || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(cleanUsername) || typeof password !== 'string' || !password) {
      return Response.json({ error: 'نام کاربری یا رمز عبور نامعتبر است.' }, { status: 400 });
    }
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !anonKey || !serviceKey) return Response.json({ error: 'تنظیمات ورود روی سرور کامل نیست.' }, { status: 500 });

    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: authEmail, error: lookupError } = await admin.rpc('lookup_auth_email_for_username', { p_username: cleanUsername });
    if (lookupError || !authEmail) return Response.json({ error: 'نام کاربری یا رمز عبور اشتباه است.' }, { status: 401 });

    const auth = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data, error } = await auth.auth.signInWithPassword({ email: authEmail, password });
    if (error || !data.session) return Response.json({ error: 'نام کاربری یا رمز عبور اشتباه است.' }, { status: 401 });
    return Response.json({ session: data.session });
  } catch {
    return Response.json({ error: 'در ورود مشکلی پیش آمد. دوباره تلاش کن.' }, { status: 500 });
  }
}
