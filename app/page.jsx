'use client';

import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';

const kinds = [
  { id: 'all', label: 'همه فایل‌ها', icon: '▦' },
  { id: 'image', label: 'تصاویر', icon: '▧' },
  { id: 'video', label: 'ویدیوها', icon: '▶' },
  { id: 'audio', label: 'موسیقی', icon: '♫' },
];
const plans = { weekly: { label: 'هفتگی', days: 7 }, monthly: { label: 'ماهانه', days: 30 }, yearly: { label: 'سالانه', days: 365 } };
const formatBytes = (n = 0) => { if (n < 1024) return `${n} B`; if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`; if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`; return `${(n / 1024 ** 3).toFixed(2)} GB`; };
const dateFa = (d) => d ? new Date(d).toLocaleDateString('fa-IR') : '—';

export default function Home() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [media, setMedia] = useState([]);
  const [members, setMembers] = useState([]);
  const [tab, setTab] = useState('all');
  const [page, setPage] = useState('library');
  const [authMode, setAuthMode] = useState('login');
  const [awaitingEmailVerification, setAwaitingEmailVerification] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [uploading, setUploading] = useState(false);
  const [search, setSearch] = useState('');
  const [viewer, setViewer] = useState(null);
  const [profileName, setProfileName] = useState('');
  const [quotaInput, setQuotaInput] = useState('5');
  const [memberSearch, setMemberSearch] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => { if (session) loadAccount(); else { setProfile(null); setMedia([]); setMembers([]); } }, [session]);

  async function loadAccount() {
    setLoading(true);
    const { data: p, error: pe } = await supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
    if (pe) setMessage(pe.message);
    setProfile(p); setProfileName(p?.display_name || ''); setQuotaInput(String(Math.round(Number(p?.quota_bytes || 5 * 1024 ** 3) / 1024 ** 3)));
    if (p?.subscription_expires_at && new Date(p.subscription_expires_at) > new Date()) {
      const { data, error } = await supabase.from('media').select('*').order('created_at', { ascending: false });
      if (error) setMessage(error.message); setMedia(data || []);
    } else setMedia([]);
    if (p?.role === 'admin') {
      const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false });
      if (error) setMessage(error.message); setMembers(data || []);
    }
    setLoading(false);
  }

  async function authenticate(e) {
    e.preventDefault(); setBusy(true); setMessage('');
    if (!supabase) { setMessage('تنظیمات Supabase در فایل .env.local وارد نشده است.'); setBusy(false); return; }
    const result = authMode === 'login'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { data: { display_name: displayName } } });
    if (result.error) setMessage(result.error.message);
    else if (authMode === 'signup' && !result.data.session) {
      setAwaitingEmailVerification(true);
      setMessage('کد تأیید به ایمیلت ارسال شد. پوشه Spam را هم بررسی کن.');
    } else if (authMode === 'signup' && result.data.session) {
      setMessage('حساب ساخته شد و ایمیل تأیید شده است. مدیر باید اشتراک را فعال کند.');
    }
    setBusy(false);
  }

  async function verifyEmailCode(e) {
    e.preventDefault();
    if (!supabase || verificationCode.trim().length !== 6) {
      setMessage('کد تأیید باید ۶ رقم باشد.');
      return;
    }
    setBusy(true); setMessage('');
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: verificationCode.trim(),
      type: 'signup',
    });
    if (error) setMessage(error.message);
    else {
      setAwaitingEmailVerification(false);
      setVerificationCode('');
      setMessage('ایمیلت با موفقیت تأیید شد. اکنون می‌توانی وارد شوی؛ مدیر باید اشتراکت را فعال کند.');
      setAuthMode('login');
    }
    setBusy(false);
  }

  async function resendVerificationCode() {
    if (!supabase || !email.trim()) return;
    setBusy(true); setMessage('');
    const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim() });
    setMessage(error ? error.message : 'کد تأیید دوباره ارسال شد. ایمیلت و پوشه Spam را بررسی کن.');
    setBusy(false);
  }

  async function uploadFile(e) {
    const file = e.target.files?.[0]; if (!file || !supabase || !session) return;
    const active = profile?.subscription_expires_at && new Date(profile.subscription_expires_at) > new Date();
    if (!profile?.can_upload || !active) { setMessage('برای آپلود به مجوز آپلود و اشتراک فعال نیاز داری.'); e.target.value = ''; return; }
    const type = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : null;
    if (!type) { setMessage('فقط فایل عکس، ویدیو یا صوتی مجاز است.'); e.target.value = ''; return; }
    const { data: allowed, error: quotaError } = await supabase.rpc('can_upload_file', { p_size: file.size });
    if (quotaError || !allowed) { setMessage(quotaError?.message || 'سهمیه فضای آپلود کافی نیست یا مجوز آپلود فعال نیست.'); e.target.value = ''; return; }
    setUploading(true); setMessage('');
    const safeName = file.name.replace(/[^\w.\-\u0600-\u06FF]/g, '_');
    const path = `${session.user.id}/${Date.now()}-${safeName}`;
    const { error: storageError } = await supabase.storage.from('private-media').upload(path, file, { upsert: false, contentType: file.type });
    if (storageError) setMessage(storageError.message);
    else {
      const { error } = await supabase.from('media').insert({ owner_id: session.user.id, storage_path: path, title: file.name, media_type: type, mime_type: file.type, size_bytes: file.size });
      if (error) { await supabase.storage.from('private-media').remove([path]); setMessage(error.message); }
      else { setMessage('فایل با موفقیت به کتابخانه مشترک اضافه شد.'); await loadAccount(); }
    }
    setUploading(false); e.target.value = '';
  }

  async function openMedia(item) {
    const { data, error } = await supabase.storage.from('private-media').createSignedUrl(item.storage_path, 60 * 60);
    if (error) { setMessage(error.message); return; }
    setViewer({ ...item, url: data.signedUrl });
  }

  async function deleteMedia(item) {
    if (!confirm('این فایل برای همه اعضا حذف شود؟')) return;
    const { error: storageError } = await supabase.storage.from('private-media').remove([item.storage_path]);
    if (storageError) { setMessage(storageError.message); return; }
    const { error } = await supabase.from('media').delete().eq('id', item.id);
    if (error) setMessage(error.message); else { setMessage('فایل حذف شد.'); await loadAccount(); }
  }

  async function saveProfile(e) {
    e.preventDefault();
    const { error } = await supabase.rpc('update_my_profile', { p_display_name: profileName.trim() || 'کاربر', p_avatar_url: profile?.avatar_url || null });
    setMessage(error ? error.message : 'پروفایل ذخیره شد.'); if (!error) await loadAccount();
  }

  async function uploadAvatar(e) {
    const file = e.target.files?.[0]; if (!file) return;
    if (!file.type.startsWith('image/')) { setMessage('فقط تصویر قابل انتخاب است.'); return; }
    if (file.size > 4 * 1024 * 1024) { setMessage('حجم عکس پروفایل باید کمتر از ۴ مگابایت باشد.'); return; }
    const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
    const path = `${session.user.id}/avatar-${Date.now()}.${ext}`;
    const { error: upError } = await supabase.storage.from('profile-avatars').upload(path, file, { upsert: true, contentType: file.type });
    if (upError) { setMessage(upError.message); return; }
    const { data } = supabase.storage.from('profile-avatars').getPublicUrl(path);
    const { error } = await supabase.rpc('update_my_profile', { p_display_name: profile?.display_name || 'کاربر', p_avatar_url: data.publicUrl });
    setMessage(error ? error.message : 'عکس پروفایل تغییر کرد.'); if (!error) await loadAccount();
  }

  async function updateMember(member, changes) {
    const { error } = await supabase.from('profiles').update(changes).eq('id', member.id);
    if (error) setMessage(error.message); else { setMessage('دسترسی کاربر به‌روزرسانی شد.'); await loadAccount(); }
  }

  async function grantPlan(member, plan) {
    if (!plan) { await updateMember(member, { subscription_plan: null, subscription_expires_at: null }); return; }
    const expires = new Date(Date.now() + plans[plan].days * 86400000).toISOString();
    await updateMember(member, { subscription_plan: plan, subscription_expires_at: expires });
  }

  async function updateQuota(member, value) {
    const gb = Math.max(1, Math.min(500, Number(value) || 1));
    await updateMember(member, { quota_bytes: Math.round(gb * 1024 ** 3) });
  }

  const active = !!profile?.subscription_expires_at && new Date(profile.subscription_expires_at) > new Date();
  const filtered = useMemo(() => media.filter(m => (tab === 'all' || m.media_type === tab) && m.title.toLowerCase().includes(search.toLowerCase())), [media, tab, search]);
  const usedBytes = media.reduce((sum, item) => sum + Number(item.size_bytes || 0), 0);
  const quotaBytes = Number(profile?.quota_bytes || 5 * 1024 ** 3);
  const shownMembers = members.filter(m => (m.display_name || '').toLowerCase().includes(memberSearch.toLowerCase()) || m.id.includes(memberSearch));

  if (!supabase) return <main className="auth-shell"><div className="auth-card"><div className="brand-mark">K</div><div className="eyebrow">PRIVATE MEDIA SPACE</div><h1>KOSHTARGAH</h1><p className="muted">برای راه‌اندازی، متغیرهای Supabase را در فایل .env.local تنظیم کن.</p><div className="notice">راهنمای نصب در README پروژه قرار دارد.</div></div></main>;

  if (!session) return <main className="auth-shell"><div className="auth-card"><div className="brand-mark">K</div><div className="eyebrow">PRIVATE MEDIA SPACE</div><h1>KOSHTARGAH</h1><p className="muted">فضای خصوصی عکس، ویدیو و موسیقی</p>
    {!awaitingEmailVerification ? <>
      <div className="auth-tabs"><button className={authMode === 'login' ? 'selected' : ''} onClick={() => { setAuthMode('login'); setMessage(''); }}>ورود</button><button className={authMode === 'signup' ? 'selected' : ''} onClick={() => { setAuthMode('signup'); setMessage(''); }}>ساخت حساب</button></div>
      <form onSubmit={authenticate}>{authMode === 'signup' && <label>نام نمایشی<input value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="نام شما" required /></label>}<label>ایمیل<input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" autoComplete="email" required /></label><label>رمز عبور<input type="password" value={password} onChange={e => setPassword(e.target.value)} minLength={6} placeholder="حداقل ۶ کاراکتر" autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} required /></label><button className="primary full" disabled={busy}>{busy ? 'لطفاً صبر کن…' : authMode === 'login' ? 'ورود به حساب' : 'ثبت‌نام و دریافت کد'}</button></form>
    </> : <>
      <div className="notice">کد ۶ رقمی ارسال‌شده به {email} را وارد کن.</div>
      <form onSubmit={verifyEmailCode}><label>کد تأیید ایمیل<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={verificationCode} onChange={e => setVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="۱۲۳۴۵۶" required /></label><button className="primary full" disabled={busy || verificationCode.length !== 6}>{busy ? 'در حال بررسی…' : 'تأیید ایمیل'}</button></form>
      <button className="secondary full" onClick={resendVerificationCode} disabled={busy}>ارسال دوباره کد</button>
      <button className="text-button" onClick={() => { setAwaitingEmailVerification(false); setVerificationCode(''); setMessage(''); }}>بازگشت</button>
    </>}
    {message && <div className="notice">{message}</div>}<p className="tiny muted">ثبت‌نام به‌تنهایی دسترسی ایجاد نمی‌کند؛ مدیر باید اشتراک حساب را فعال کند.</p></div></main>;

  return <main className="app-shell">
    <aside className="sidebar"><div className="brand"><span className="brand-mark small">K</span><div><b>KOSHTARGAH</b><small>PRIVATE MEDIA SPACE</small></div></div><div className="side-label">فضای رسانه</div>
      {kinds.map(k => <button key={k.id} onClick={() => { setTab(k.id); setPage('library'); }} className={`side-link ${page === 'library' && tab === k.id ? 'active' : ''}`}><span>{k.icon}</span>{k.label}</button>)}
      <button onClick={() => setPage('profile')} className={`side-link ${page === 'profile' ? 'active' : ''}`}><span>◉</span>پروفایل من</button>
      {profile?.role === 'admin' && <button onClick={() => setPage('admin')} className={`side-link ${page === 'admin' ? 'active' : ''}`}><span>♛</span>مدیریت کاربران</button>}
      <div className="side-bottom"><div className="avatar">{profile?.avatar_url ? <img src={profile.avatar_url} alt="" /> : (profile?.display_name || 'K')[0]}</div><div className="user-mini"><b>{profile?.display_name || 'کاربر'}</b><small>{session.user.email}</small></div><button className="logout" onClick={() => supabase.auth.signOut()}>خروج</button></div>
    </aside>
    <section className="main-area">
      {page === 'library' && <><header className="topbar"><div><div className="eyebrow">YOUR PRIVATE COLLECTION</div><h2>کتابخانه رسانه</h2></div><div className="top-actions"><input className="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="جست‌وجو در فایل‌ها…" />{profile?.can_upload && active && <label className="primary upload-btn">{uploading ? 'در حال آپلود…' : '+ آپلود فایل'}<input type="file" accept="image/*,video/*,audio/*" onChange={uploadFile} disabled={uploading} hidden /></label>}</div></header>
        {!active ? <div className="locked"><div className="lock-icon">⌑</div><h2>اشتراک فعالی وجود ندارد</h2><p>برای مشاهده کتابخانه، از مدیر سایت بخواه اشتراک حسابت را فعال کند.</p></div> : <><div className="welcome-row"><div><h3>خوش اومدی، {profile?.display_name || 'کاربر'} 👋</h3><p className="muted">تمام رسانه‌های منتشرشده برای اعضای دارای اشتراک در دسترس هستند.</p></div><div className="subscription-pill"><i /> اشتراک فعال · تا {dateFa(profile.subscription_expires_at)}</div></div>
          <div className="stats"><div className="stat-card"><span>تعداد فایل‌ها</span><b>{media.length}</b><small>در کتابخانه مشترک</small></div><div className="stat-card"><span>فضای مصرف‌شده توسط کتابخانه</span><b>{formatBytes(usedBytes)}</b><small>حجم کل رسانه‌های قابل مشاهده</small></div><div className="stat-card"><span>سطح دسترسی</span><b>{profile?.role === 'admin' ? 'مدیر' : profile?.can_upload ? 'آپلودکننده' : 'مشترک'}</b><small>{profile?.can_upload ? `سهمیه آپلود شما: ${formatBytes(quotaBytes)}` : 'فقط مشاهده رسانه‌ها'}</small></div></div>
          {profile?.can_upload && <div className="quota-box"><div><b>فضای آپلود حساب شما</b><span>{formatBytes(Math.min(usedBytes, quotaBytes))} از {formatBytes(quotaBytes)}</span></div><div className="progress"><i style={{ width: `${Math.min(100, usedBytes / Math.max(quotaBytes, 1) * 100)}%` }} /></div></div>}
          <div className="section-heading"><div><h3>همه رسانه‌ها</h3><p className="muted">محتوای مشترک اعضا</p></div><span className="count">{filtered.length} فایل</span></div>
          {filtered.length ? <div className="media-grid">{filtered.map(item => <article className="media-card" key={item.id}><button className="preview" onClick={() => openMedia(item)}>{item.media_type === 'image' ? '▧' : item.media_type === 'video' ? '▶' : '♫'}<span>برای مشاهده کلیک کن</span></button><div className="media-info"><div><b title={item.title}>{item.title}</b><small>{item.media_type === 'image' ? 'تصویر' : item.media_type === 'video' ? 'ویدیو' : 'صوت'} · {formatBytes(item.size_bytes)}</small></div>{(item.owner_id === session.user.id || profile?.role === 'admin') && <button className="delete" onClick={() => deleteMedia(item)}>حذف</button>}</div></article>)}</div> : <div className="empty"><div>▧</div><b>هنوز فایلی اینجا نیست</b><p>فایل‌های منتشرشده در این بخش برای همه مشترکین نمایش داده می‌شوند.</p></div>}</>}
      </>}

      {page === 'profile' && <><header className="topbar"><div><div className="eyebrow">ACCOUNT SETTINGS</div><h2>پروفایل من</h2></div></header><div className="settings-card"><div className="profile-top"><div className="profile-avatar">{profile?.avatar_url ? <img src={profile.avatar_url} alt="تصویر پروفایل" /> : (profile?.display_name || 'K')[0]}</div><div><h3>{profile?.display_name || 'کاربر'}</h3><p className="muted">{session.user.email}</p><label className="secondary upload-avatar">تغییر عکس پروفایل<input type="file" accept="image/*" onChange={uploadAvatar} hidden /></label></div></div><form onSubmit={saveProfile} className="profile-form"><label>نام نمایشی<input value={profileName} onChange={e => setProfileName(e.target.value)} maxLength={60} /></label><button className="primary">ذخیره تغییرات</button></form><div className="profile-details"><div><span>وضعیت اشتراک</span><b className={active ? 'good' : 'bad'}>{active ? 'فعال' : 'غیرفعال'}</b></div><div><span>نوع اشتراک</span><b>{plans[profile?.subscription_plan]?.label || 'ندارد'}</b></div><div><span>تاریخ انقضا</span><b>{dateFa(profile?.subscription_expires_at)}</b></div><div><span>مجوز آپلود</span><b>{profile?.can_upload ? 'دارد' : 'ندارد'}</b></div></div></div></>}

      {page === 'admin' && profile?.role === 'admin' && <><header className="topbar"><div><div className="eyebrow">ADMIN CONTROL CENTER</div><h2>مدیریت کاربران</h2></div><div className="count">{members.length} حساب ثبت‌شده</div></header><div className="admin-intro"><b>پنل مدیریت KOSHTARGAH</b><p>اشتراک و مجوز آپلود را دستی مدیریت کن. این سایت پرداخت آنلاین ندارد.</p></div><input className="search member-search" value={memberSearch} onChange={e => setMemberSearch(e.target.value)} placeholder="جست‌وجو با نام یا شناسه کاربر…" />
        <div className="member-list">{shownMembers.map(m => { const isActive = m.subscription_expires_at && new Date(m.subscription_expires_at) > new Date(); return <article className="member-card" key={m.id}><div className="member-head"><div className="avatar">{m.avatar_url ? <img src={m.avatar_url} alt="" /> : (m.display_name || 'K')[0]}</div><div className="member-name"><b>{m.display_name || 'کاربر'}</b><small>{m.id}</small></div><span className={`status ${isActive ? 'on' : 'off'}`}>{isActive ? 'اشتراک فعال' : 'بدون اشتراک'}</span></div><div className="member-controls"><label>اشتراک<select value={m.subscription_plan || ''} onChange={e => grantPlan(m, e.target.value)}><option value="">بدون اشتراک</option><option value="weekly">۷ روزه</option><option value="monthly">۳۰ روزه</option><option value="yearly">۳۶۵ روزه</option></select></label><label>نقش<select value={m.role} onChange={e => updateMember(m, { role: e.target.value })}><option value="member">عضو</option><option value="admin">مدیر</option></select></label><label>مجوز آپلود<select value={String(m.can_upload)} onChange={e => updateMember(m, { can_upload: e.target.value === 'true' })}><option value="false">ندارد</option><option value="true">دارد</option></select></label><label>فضا (GB)<input type="number" min="1" max="500" defaultValue={Math.round(Number(m.quota_bytes || 5 * 1024 ** 3) / 1024 ** 3)} onBlur={e => updateQuota(m, e.target.value)} /></label></div><div className="member-foot"><span>انقضا: {dateFa(m.subscription_expires_at)}</span><span>ثبت‌نام: {dateFa(m.created_at)}</span></div></article>; })}</div>
      </>}
      {loading && <div className="loading">در حال دریافت اطلاعات…</div>}
      {message && <div className="toast" onClick={() => setMessage('')}>{message} <b>×</b></div>}
      {viewer && <div className="viewer-backdrop" onClick={() => setViewer(null)}><div className="viewer-box" onClick={e => e.stopPropagation()}><div className="viewer-head"><b>{viewer.title}</b><button onClick={() => setViewer(null)}>×</button></div>{viewer.media_type === 'image' ? <img className="viewer-image" src={viewer.url} alt={viewer.title} /> : viewer.media_type === 'video' ? <video className="viewer-player" src={viewer.url} controls controlsList="nodownload noplaybackrate" disablePictureInPicture playsInline onContextMenu={e => e.preventDefault()} /> : <audio className="viewer-audio" src={viewer.url} controls controlsList="nodownload" onContextMenu={e => e.preventDefault()} />}</div></div>}
    </section>
  </main>;
}
