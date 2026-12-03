// backend/utils/validators.js
const isValidCaseCode = (s = '') => /^CRIP-\d{4}-\d{4}$/.test(s);

const isPhoneVE = (s = '') => /^(?:\+58|0058|0)?(?:4(?:12|14|16|24|26)|2\d{2})\d{7}$/.test(
  s.replace(/\D/g, '')
);

const isCedulaVE = (s = '') => /^[VEJPG]?-?\d{6,9}$/i.test(String(s).replace(/\s/g, ''));

const isBinancePayId = (s = '') => /^\d{9,12}$/.test(String(s));

module.exports = { isValidCaseCode, isPhoneVE, isCedulaVE, isBinancePayId };