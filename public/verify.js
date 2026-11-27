const resultEl = document.getElementById('result');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

async function verify(code) {
  if (!resultEl) return;

  resultEl.innerHTML = '<div class="card"><p>جارٍ التحقق من الوثيقة...</p></div>';

  try {
    const response = await fetch('/api/verify/' + encodeURIComponent(code));
    if (!response.ok) throw new Error('Verification failed');

    const data = await response.json();

    if (!data.found) {
      resultEl.innerHTML = '<div class="card"><h3>تعذر العثور على الوثيقة</h3></div>';
      return;
    }

    const d = data.record;
    const valid = d.status === 'valid';
    const fileUrl = '/api/document/' + encodeURIComponent(d.code) + '/file';

    let qrImage = '';
    try {
      const qrResponse = await fetch('/api/verify/' + encodeURIComponent(d.code) + '/qr');
      if (qrResponse.ok) {
        const qrData = await qrResponse.json();
        qrImage = qrData.qr || '';
      }
    } catch (e) {
      console.error('QR unavailable', e);
    }

    resultEl.innerHTML = `
      <div class="card">
        <div class="notice ${valid ? 'good' : 'bad'}">
          <h3>${valid ? '✓ وثيقة سارية ومسجلة' : '⚠ الوثيقة ملغاة'}</h3>
          <p>${valid ? 'تم العثور على الوثيقة في سجل التحقق.' : 'هذه الوثيقة ملغاة.'}</p>
        </div>

        <h3 class="section-heading">بيانات التحقق</h3>

        <div class="details">
          <div>
            <small>رقم الوثيقة</small>
            <strong>${esc(d.code)}</strong>
          </div>
          <div>
            <small>مركز المصدر</small>
            <strong>YAMEN</strong>
          </div>
          <div>
            <small>مصدر التحقق</small>
            <strong>سجل التحقق الإلكتروني لشركة جت</strong>
          </div>
          <div>
            <small>حالة الوثيقة</small>
            <strong>${valid ? 'سارية' : 'ملغاة'}</strong>
          </div>
        </div>

        ${valid && d.filename ? `
          <div class="document-section">
            <h3 class="section-heading">صورة الوثيقة</h3>
            <div class="document-image">
              <img src="${fileUrl}" alt="صورة الوثيقة" />
            </div>
          </div>
        ` : ''}

        ${qrImage ? `
          <div class="qr-section">
            <h3 class="section-heading">رمز التحقق QR</h3>
            <img class="verification-qr" src="${qrImage}" alt="رمز QR للتحقق من الوثيقة">
            <p>امسح الرمز للوصول إلى صفحة التحقق من الوثيقة.</p>
          </div>
        ` : ''}
      </div>`;
  } catch (error) {
    resultEl.innerHTML = '<div class="card"><div class="notice bad">تعذر الاتصال بالخادم. حاول مرة أخرى.</div></div>';
  }
}

const code = new URLSearchParams(location.search).get('code');
if (code) verify(code);
