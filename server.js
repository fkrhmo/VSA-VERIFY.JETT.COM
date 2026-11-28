const express = require('express');
const multer = require('multer');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const BASE_URL = (process.env.BASE_URL || '').replace(/\/$/, '');
const ADMIN_PASSWORD = process.env.JET_ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) {
  console.error('Set JET_ADMIN_PASSWORD before starting the server.');
  process.exit(1);
}
const STORAGE_DIR = process.env.STORAGE_DIR || __dirname;
const DATA_DIR = path.join(STORAGE_DIR, 'data');
const UPLOAD_DIR = path.join(STORAGE_DIR, 'uploads');
const DB = path.join(DATA_DIR, 'documents.json');
fs.mkdirSync(DATA_DIR, {recursive:true}); fs.mkdirSync(UPLOAD_DIR,{recursive:true});
if (!fs.existsSync(DB)) fs.writeFileSync(DB, '[]');
const readDocs = () => JSON.parse(fs.readFileSync(DB, 'utf8'));
const writeDocs = d => fs.writeFileSync(DB, JSON.stringify(d,null,2));
const sessions = new Set();
app.use(express.json({limit:'100kb'}));
app.use(express.static(path.join(__dirname,'public')));
const storage = multer.diskStorage({destination:UPLOAD_DIR,filename:(req,file,cb)=>cb(null,crypto.randomUUID()+path.extname(file.originalname).toLowerCase())});
const upload = multer({storage,limits:{fileSize:10*1024*1024},fileFilter:(req,file,cb)=>cb(null,/^(application\/pdf|image\/(png|jpeg))$/.test(file.mimetype))});
function auth(req,res,next){const t=req.headers.authorization?.replace(/^Bearer\s+/,''); if(t&&sessions.has(t)) return next(); return res.status(401).json({error:'Unauthorized'});}
app.post('/api/admin/login',(req,res)=>{if(req.body?.password!==ADMIN_PASSWORD)return res.status(401).json({error:'كلمة المرور غير صحيحة'}); const t=crypto.randomBytes(32).toString('hex');sessions.add(t);res.json({token:t});});
app.post('/api/admin/logout',auth,(req,res)=>{sessions.delete(req.headers.authorization?.replace(/^Bearer\s+/,'')||'');res.json({ok:true});});
app.get('/api/verify/:code',(req,res)=>{const d=readDocs().find(x=>x.code.toLowerCase()===req.params.code.toLowerCase());if(!d)return res.json({found:false});res.json({found:true,record:{code:d.code,holder:d.holder,documentType:d.documentType,issuer:d.issuer||'شركة جت لنقل الركاب',issueDate:d.issueDate,status:d.status,filename:d.filename,createdAt:d.createdAt}});});
app.get('/api/verify/:code/qr',async(req,res)=>{
try {
const code=req.params.code;
const d=readDocs().find(x=>x.code.toLowerCase()===code.toLowerCase());
if (!d) return res.status(404).json({error:'Not found'});
const url=(BASE_URL || (req.protocol+'://'+req.get('host')))+'/verify.html?code='+encodeURIComponent(d.code);
res.json({url,qr:await QRCode.toDataURL(url,{width:480,margin:2})});
} catch(e) {
res.status(500).json({error:'QR generation failed'});
}
});
app.get('/api/document/:code/file',(req,res)=>{const d=readDocs().find(x=>x.code.toLowerCase()===req.params.code.toLowerCase());if(!d||d.status!=='valid'||!d.filename)return res.status(404).send('الوثيقة غير متاحة');res.sendFile(path.join(UPLOAD_DIR,d.filename));});
app.get('/api/admin/documents',auth,(req,res)=>res.json(readDocs().map(({filename,...x})=>x)));
app.post('/api/admin/documents',auth,upload.single('file'),(req,res)=>{try{const {code,status='valid'}=req.body;if(!code?.trim()){if(req.file)fs.unlinkSync(req.file.path);return res.status(400).json({error:'أدخل رقم الوثيقة'});}const docs=readDocs();if(docs.some(x=>x.code.toLowerCase()===code.trim().toLowerCase())){if(req.file)fs.unlinkSync(req.file.path);return res.status(409).json({error:'رقم الوثيقة مسجل مسبقاً'});}const d={id:crypto.randomUUID(),code:code.trim(),holder:'',documentType:'',issuer:'شركة جت لنقل الركاب',issueDate:'',status:['valid','cancelled'].includes(status)?status:'valid',filename:req.file?.filename||null,createdAt:new Date().toISOString()};docs.unshift(d);writeDocs(docs);const url=(BASE_URL||`${req.protocol}://${req.get('host')}`)+`/verify.html?code=${encodeURIComponent(d.code)}`;res.json({ok:true,document:d,verifyUrl:url,qrDataUrl:null});}catch(e){console.error(e);res.status(500).json({error:'تعذر حفظ الوثيقة'});}});
app.post('/api/admin/documents/:id/status',auth,(req,res)=>{const docs=readDocs(),d=docs.find(x=>x.id===req.params.id);if(!d)return res.status(404).json({error:'Not found'});d.status=req.body.status==='cancelled'?'cancelled':'valid';writeDocs(docs);res.json({ok:true});});
app.get('/api/admin/qr/:code',auth,async(req,res)=>{const code=req.params.code;const url=(BASE_URL||`${req.protocol}://${req.get('host')}`)+`/verify.html?code=${encodeURIComponent(code)}`;res.json({url,qr:await QRCode.toDataURL(url,{width:480,margin:2})});});
app.get('/verify.html',(req,res)=>res.sendFile(path.join(__dirname,'public','verify.html')));
app.get('/admin.html',(req,res)=>res.sendFile(path.join(__dirname,'public','admin.html')));

app.post('/api/admin/migrate',auth,upload.array('files',10),(req,res)=>{
  const uploaded=req.files||[];
  try {
    if(readDocs().length!==0) {
      uploaded.forEach(f=>fs.unlinkSync(f.path));
      return res.status(409).json({error:'Destination is not empty'});
    }
    const incoming=JSON.parse(req.body.manifest||'null');
    if(!Array.isArray(incoming)||incoming.length!==4)
      throw new Error('Expected four records');

    const files=new Map(uploaded.map(f=>[f.originalname,f.filename]));
    const docs=incoming.map(d=>{
      if(!d||!d.id||!d.code) throw new Error('Invalid record');
      const copy={...d};
      if(d.filename) {
        const saved=files.get(path.basename(d.filename));
        if(!saved) throw new Error('Missing image: '+d.filename);
        copy.filename=saved;
      }
      return copy;
    });

    if(docs.filter(d=>d.filename).length!==uploaded.length)
      throw new Error('File count mismatch');

    writeDocs(docs);
    res.json({ok:true,documents:docs.length,files:uploaded.length});
  } catch(e) {
    uploaded.forEach(f=>{try{fs.unlinkSync(f.path)}catch(_){}});
    res.status(400).json({error:e.message});
  }
});
app.listen(PORT,'0.0.0.0',()=>console.log(`JET portal running at http://localhost:${PORT}`));
