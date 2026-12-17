const crypto = require('crypto');

const ALLOWED_FILES = new Set([
  'programs.json', 'stories.json', 'people.json',
  'es/programs.json', 'es/stories.json', 'es/people.json'
]);

function send(res, status, body) {
  res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  res.end(JSON.stringify(body));
}

function authorized(req) {
  const provided = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || req.headers['x-cms-key'] || '';
  if (!provided || String(provided).length > 512) return false;
  const hashed = crypto.createHash('sha256').update(String(provided)).digest('hex');
  let named = {};
  try { named = JSON.parse(process.env.CMS_EDITOR_KEY_HASHES || '{}'); } catch (_) { return false; }
  for (const [name, digest] of Object.entries(named)) {
    if (typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest) && crypto.timingSafeEqual(Buffer.from(hashed),Buffer.from(digest))) return name;
  }
  return false;
}

function githubConfig() {
  return {
    token: process.env.GITHUB_TOKEN,
    repo: process.env.GITHUB_REPO,
    branch: process.env.GITHUB_BRANCH || 'main'
  };
}

async function github(path, options = {}) {
  const { token } = githubConfig();
  const response = await fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data.message ? `: ${data.message}` : '';
    throw Object.assign(new Error(`GitHub request failed (${response.status})${detail}`), {status: response.status});
  }
  return data;
}

function filePath(relativePath) {
  return `data/content/${relativePath}`;
}

async function readSource(relativePath, branch) {
  const { repo } = githubConfig();
  const data = await github(`/repos/${repo}/contents/${filePath(relativePath)}?ref=${encodeURIComponent(branch)}`);
  const decoded = Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8');
  return { path: relativePath, sha: data.sha, data: JSON.parse(decoded) };
}

async function loadFiles() {
  const files={}, revisions={};
  const {repo,branch}=githubConfig();
  const ref=await github(`/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
  await Promise.all([...ALLOWED_FILES].map(async path=>{
    const source=await readSource(path,ref.object.sha);files[path]=source.data;revisions[path]=source.sha;
  }));
  return {files,revisions};
}

function validateChanges(files) {
  if (!files || typeof files !== 'object' || Array.isArray(files) || !Object.keys(files).length) throw new Error('No content changes were supplied.');
  for (const [relativePath, value] of Object.entries(files)) {
    if (!ALLOWED_FILES.has(relativePath)) throw new Error(`Editing ${relativePath} is not allowed.`);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${relativePath} must contain a JSON object.`);
    JSON.stringify(value);
  }
}

function assertArticle(a,localized=false) {
  if(!Array.isArray(a.blocks)) throw new Error('Article needs content blocks.');
  for(const b of a.blocks){
    if(!b||!['paragraph','heading','image'].includes(b.type)) throw new Error('Invalid article block.');
    if(b.type==='image'){
      if(typeof b.image!=='string'||!/^[-a-zA-Z0-9_.]+\.(jpg|jpeg|png|webp)$/i.test(b.image)||!b.alt?.trim()||!Number.isInteger(b.width)||!Number.isInteger(b.height)||b.width<1||b.height<1||b.width>20000||b.height>20000)throw new Error('Every article image needs a valid filename, description and dimensions.');
    }else if(typeof b.text!=='string'||!b.text.trim())throw new Error('Empty article text block.');
  }
  if(!localized&&a.consentStatus==='cleared'&&(!a.author?.trim()||!a.title?.trim()||!a.summary?.trim()||!a.heroImage||!a.heroAlt?.trim()||!a.socialImage||!a.blocks.length))throw new Error('Published articles need title, author, summary, hero image, social image, descriptions and content.');
}
function validateUploads(uploads) {
  if(!uploads||typeof uploads!=='object'||Array.isArray(uploads))throw Error('Invalid uploads.');
  const result={};let total=0;
  for(const [name,data] of Object.entries(uploads)){
    if(!/^cms-[a-f0-9-]{36}\.(jpg|png|webp)$/.test(name)||typeof data!=='string')throw Error('Invalid media filename.');
    const m=data.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if(!m)throw Error('Upload JPEG, PNG or WebP only.');
    const bytes=Buffer.from(m[2],'base64');
    const valid=m[1]==='jpeg'?name.endsWith('.jpg')&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255:m[1]==='png'?name.endsWith('.png')&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):name.endsWith('.webp')&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
    if(!valid||bytes.length>2000000)throw Error('Invalid or oversized photo.');
    total+=bytes.length;if(total>2500000)throw Error('Publish at most 2.5 MB of photos per batch.');
    result[name]=m[2];
  }
  return result;
}
function verifySchema(path,value,current) {
  if(path==='stories.json'){
    if(!Array.isArray(value.items))throw Error('Stories must be a list.');
    const slugs=new Set();
    for(const a of value.items){if(!a||!/^[-a-z0-9]+$/.test(a.slug)||slugs.has(a.slug))throw Error('Invalid or duplicate story slug.');slugs.add(a.slug); if(a.type==='article'){assertArticle(a); if(a.consentStatus==='cleared'&&!a.consentNote)throw Error('Confirm publication permission.');}}
  }
  if(path==='es/stories.json'){
    if(!value.items||Array.isArray(value.items))throw Error('Invalid Spanish stories.');
    for(const a of Object.values(value.items)){if('blocks' in a){assertArticle(a,true);if(!a.title?.trim()||!a.summary?.trim()||!a.blocks.length)throw Error('Spanish article needs title, summary and body.');}}
  }
  if(path==='programs.json'){
    if(!Array.isArray(value.items)||JSON.stringify(value.items.map(x=>x.slug))!==JSON.stringify(current.items.map(x=>x.slug)))throw Error('Existing program identifiers cannot change.');
    for(const a of value.items)if(!a.name||!Array.isArray(a.narrativeLeft)||!Array.isArray(a.narrativeRight))throw Error('Program needs a name and both story sections.');
  }
  if(path==='people.json' && (!Array.isArray(value.team)||!value.team.length||value.team.some(person=>!person.name?.trim()||!person.role?.trim())))throw Error('Every team member needs a name and role.');
}
// GitHub may still be calculating mergeability immediately after PR creation.
// Retry the same PR only while both revisions remain pinned.
async function publishPull(repo, base, expectedBase, pull) {
  const path = `/repos/${repo}/pulls/${pull.number}`;
  const changed = 'The site changed during publishing. Keep this tab open and compare your edits with the live page before trying again.';
  for (const delay of [0, 500, 1000, 2000, 3000]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const current = await github(path);
    if (current.head.sha !== pull.head.sha || current.base.ref !== base) throw Error(changed);
    if (current.merged) return { merged: true, sha: current.merge_commit_sha };
    if (current.state !== 'open' || current.base.sha !== expectedBase || current.mergeable === false) throw Error(changed);
    if (current.mergeable !== true) continue;
    try {
      return await github(path + '/merge', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ merge_method: 'squash', sha: pull.head.sha })
      });
    } catch (error) {
      if (error.status !== 405 || !/Base branch was modified/i.test(error.message)) throw error;
    }
  }
  throw Error('Your edits were saved for review but are not live. Keep this tab open and contact the site owner. Please do not publish again.');
}

async function createDraft(files, message, revisions, uploads, editor) {
  const { repo, branch: base } = githubConfig();
  const ref = await github(`/repos/${repo}/git/ref/heads/${encodeURIComponent(base)}`);
  const media=validateUploads(uploads||{});
  if(!revisions||typeof revisions!=='object')throw Error('Reload the editor before publishing.');
  for(const [path,value] of Object.entries(files)){
    const original=await readSource(path,ref.object.sha);
    if(revisions[path]!==original.sha)throw Error('Content changed since you opened it. Reload before publishing.');
    verifySchema(path,value,original.data);
    if(path==='stories.json'){
      for(const a of value.items.filter(x=>x.type==='article')){
        const prev=original.data.items.find(x=>x.slug===a.slug);
        if((!prev||prev.consentStatus!=='cleared')&&a.consentStatus!=='cleared')throw Error('Save unpublished articles as local drafts, not to the public repository. Confirm permission before publishing.');
        if(a.consentStatus==='cleared'){
          const es=files['es/stories.json']||(await readSource('es/stories.json',ref.object.sha)).data;
          const translated=es.items?.[a.slug];
          if(!translated?.title?.trim()||!translated?.summary?.trim()||!translated?.blocks?.length)throw Error('Complete the Spanish article before publishing.');
          assertArticle(translated,true);
        }
      }
    }
  }
  if (files['es/stories.json'] && !files['stories.json']) {
    const original = await readSource('stories.json',ref.object.sha);
    for (const article of original.data.items.filter(a=>a.type==='article' && a.consentStatus==='cleared')) {
      const translated = files['es/stories.json'].items[article.slug];
      if (!translated?.blocks?.length) throw Error('Keep a complete Spanish translation for each published article.');
    }
  }
  const branch = `cms/${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${crypto.randomBytes(3).toString('hex')}`;
  await github(`/repos/${repo}/git/refs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: ref.object.sha }) });
  for (const [relativePath, value] of Object.entries(files)) {
    const current = await readSource(relativePath, branch);
    const content = Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8').toString('base64');
    await github(`/repos/${repo}/contents/${filePath(relativePath)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message || `Update PCC content: ${relativePath}`, content, sha: current.sha, branch })
    });
  }
  for(const [name,content] of Object.entries(media)){
    await github(`/repos/${repo}/contents/assets/img/${name}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'Add PCC approved media',content,branch})});
  }
  const pull = await github(`/repos/${repo}/pulls`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: (message || 'Update PCC content').slice(0,180),
      head: branch,
      base,
      body: `This change was published from the PCC Content Editor by ${editor}.\n\nChanged files:\n${Object.keys(files).map((path) => `- ${path}`).join('\n')}\n\nThe branch and pull request are retained as the change record. The repository workflow runs the site checks and Vercel deployment.`
    })
  });
  const merge = await publishPull(repo, base, ref.object.sha, pull);
  if (!merge.merged) {
    throw new Error(`The draft was saved but could not be published${merge.message ? `: ${merge.message}` : '.'}`);
  }
  try {
    await github(`/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'DELETE' });
  } catch (_) {
    // Branch cleanup is best effort. The merged commit and PR remain the
    // durable record even if GitHub briefly refuses deletion.
  }
  return { published: true, branch, pullRequestUrl: pull.html_url, commitSha: merge.sha, revisions:Object.fromEntries(await Promise.all(Object.keys(files).map(async path=>[path,(await readSource(path,merge.sha)).sha]))) };
}

module.exports = async function handler(req, res) {
  const editor=authorized(req);
  if (!editor) return send(res, 401, { error: 'This editor requires the PCC editor key.' });
  if (req.method === 'GET') {
    const config = githubConfig();
    if (!config.token || !config.repo) return send(res, 503, { error: 'The hosted editor is not connected to its GitHub repository yet. Use the local editor or ask the site owner to finish the one-time setup.' });
    try {
      const query=req.query||{};
      if(query.history){
        const path=String(query.history);if(!ALLOWED_FILES.has(path))return send(res,400,{error:'Invalid collection.'});
        const {repo,branch}=config;
        const history=await github(`/repos/${repo}/commits?sha=${encodeURIComponent(branch)}&path=${encodeURIComponent(filePath(path))}&per_page=15`);
        if(query.revision){const revision=String(query.revision);if(!history.some(h=>h.sha===revision))return send(res,400,{error:'Version not available.'});return send(res,200,{data:(await readSource(path,revision)).data});}
        return send(res,200,{history:history.map(h=>({sha:h.sha,date:h.commit.author.date.slice(0,10),message:h.commit.message.split('\n')[0]}))});
      }
      return send(res, 200, { mode: 'github', branch: config.branch, editor, ...await loadFiles() });
    }
    catch (error) { return send(res, 502, { error: error.message }); }
  }
  if (req.method === 'POST') {
    const config = githubConfig();
    if (!config.token || !config.repo) return send(res, 503, { error: 'The hosted editor is not connected to its GitHub repository yet.' });
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      validateChanges(body.files);
      return send(res, 200, await createDraft(body.files, body.message, body.revisions, body.uploads, editor));
    } catch (error) { return send(res, 400, { error: error.message }); }
  }
  res.setHeader('Allow', 'GET, POST');
  return send(res, 405, { error: 'Method not allowed.' });
};
