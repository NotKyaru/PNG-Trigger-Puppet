import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
// Nunito, the panel's rounded font: only the Latin part (Latin-1, so accents too), baked into the .exe.
import nunito from '@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2?url';

const font = new FontFace('Nunito', `url(${nunito}) format('woff2')`, { weight: '200 1000', display: 'swap' });
document.fonts.add(font);
font.load().catch(() => {}); // the Segoe UI fallback in app.css covers a failure

mount(App, { target: document.body });
