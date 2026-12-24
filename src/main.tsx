import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

// No <StrictMode>: its double-mounting subscribes realtime channels twice in
// development, which the Supabase client reports as an error.
createRoot(document.getElementById('root')!).render(<App />);
