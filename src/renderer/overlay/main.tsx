import 'goflow-core/styles.css';
import './overlay.css';
import { createRoot } from 'react-dom/client';
import { OfferMarks, Overlay } from './Overlay';

// The same page serves both overlay windows: the tips, and the marks over the augment cards (#offer).
createRoot(document.getElementById('root')!).render(location.hash === '#offer' ? <OfferMarks /> : <Overlay />);
