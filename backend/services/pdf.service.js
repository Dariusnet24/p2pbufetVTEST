// backend/services/pdf.service.js
const fs = require('fs/promises');
const path = require('path');
const Handlebars = require('handlebars');
const puppeteer = require('puppeteer-core');
const logger = require('../utils/logger');

const TEMPLATES_DIR = path.join(__dirname, '..', 'templates');
const templateCache = new Map();

async function compileTemplate(name) {
  if (templateCache.has(name)) return templateCache.get(name);
  const file = path.join(TEMPLATES_DIR, `${name}.hbs`);
  const src = await fs.readFile(file, 'utf8');
  const compiled = Handlebars.compile(src, { noEscape: false });
  templateCache.set(name, compiled);
  return compiled;
}

let browserPromise = null;
async function getBrowser() {
  if (browserPromise) return browserPromise;
  browserPromise = puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH
      || '/usr/bin/chromium-browser',
    headless: 'new',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu'
    ]
  });
  return browserPromise;
}

/**
 * Genera un PDF a partir de una plantilla Handlebars.
 * @param {string} templateName  Nombre sin extensión (ej: 'escrito-citacion')
 * @param {Object} data          Contexto para la plantilla
 * @returns {Promise<Buffer>}    PDF binario
 */
async function renderPDF(templateName, data) {
  const compile = await compileTemplate(templateName);
  const html = compile(data);

  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: 'networkidle0' });

    const pdf = await page.pdf({
      format: 'Letter',
      printBackground: true,
      margin: { top: '20mm', bottom: '20mm', left: '18mm', right: '18mm' },
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: `
        <div style="font-size:9px;width:100%;text-align:center;color:#666;">
          Documento confidencial · Página <span class="pageNumber"></span>
          de <span class="totalPages"></span>
        </div>`
    });

    return Buffer.from(pdf);
  } catch (err) {
    logger.error({ err: err.message }, 'PDF render failed');
    throw Object.assign(new Error('Fallo generando PDF'), { status: 500 });
  } finally {
    await page.close();
  }
}

async function closeBrowser() {
  if (browserPromise) {
    const b = await browserPromise;
    await b.close();
    browserPromise = null;
  }
}

module.exports = { renderPDF, closeBrowser };