import { build } from 'esbuild';
await build({ entryPoints: ['node_modules/qrcode/lib/browser.js'], bundle: true, format: 'iife', globalName: 'QRCode', outfile: 'public/assets/qrcode.js', minify: true });
