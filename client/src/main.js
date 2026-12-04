// The entry point: create the Vue app, give it Pinia (shared state), and mount it on #app.
import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import './styles/main.css';

createApp(App).use(createPinia()).mount('#app');
