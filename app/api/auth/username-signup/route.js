import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';

export async function POST(request) {
  try {
    const { username, password, displayName } = await request.json();
    const cleanUsername = String(username || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(cleanUsername)) {
      return Response.json({ error: 'نام کاربری باید ۳ تا ۳۰ حرف و فقط شامل حروف انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.' }, { status: 400 });
    }
    if (typeof password !== 'string' || password.length < 8) return Response.json({ error: 'رمز عبور باید حداقل ۸ کاراکتر باشد.' }, { status: 400 });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !anonKey || !serviceKey) return Response.json({ error: 'تنظیمات ثبت‌نام روی سرور کامل نیست.' }, { status: 500 });

    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: existing, error: checkError } = await admin.from('profiles').select('username').ilike('username', cleanUsername).maybeSingle();
    if (checkError) return Response.json({ error: 'پایگاه داده ورود آماده نیست؛ ابتدا migration نام کاربری را اجرا کن.' }, { status: 500 });
    if (existing) return Response.json({ error: 'این نام کاربری قبلاً انتخاب شده است.' }, { status: 409 });

    // Internal synthetic address: the user never needs to enter or own an email address.
    const internalEmail = `${cleanUsername}@users.koshtargah.invalid`;
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: internalEmail,
      password,
      email_confirm: true,
      user_metadata: { username: cleanUsername, display_name: String(displayName || cleanUsername).trim().slice(0, 60) || cleanUsername },
    });
    if (createError || !created.user) return Response.json({ error: createError?.message || 'ساخت حساب انجام نشد.' }, { status: 400 });

    const auth = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data, error } = await auth.auth.signInWithPassword({ email: internalEmail, password });
    if (error || !data.session) return Response.json({ error: 'حساب ساخته شد، اما ورود خودکار انجام نشد. با نام کاربری وارد شو.' }, { status: 201 });
    return Response.json({ session: data.session }, { status: 201 });
  } catch {
    return Response.json({ error: 'در ثبت‌نام مشکلی پیش آمد. دوباره تلاش کن.' }, { status: 500 });
  }
}
