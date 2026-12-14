import { mount } from 'svelte';
import App from './App.svelte';
// oxlint-disable-next-line import/no-unassigned-import -- global stylesheet
import './app.css';

const app = mount(App, { target: document.getElementById('app')! });

export default app;
