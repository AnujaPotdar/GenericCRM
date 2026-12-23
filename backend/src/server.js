import 'dotenv/config';
import { createApp } from './app.js';
import { initializeFirebase } from './config/firebase.js';

const port = Number(process.env.PORT || 5000);
initializeFirebase();

createApp().listen(port, () => {
  console.log(`GenericCRM API listening on port ${port}`);
});
