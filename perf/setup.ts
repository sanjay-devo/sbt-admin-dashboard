import './fakeMaps';
// jsdom lacks these
(globalThis as unknown as { scrollTo: () => void }).scrollTo = () => undefined;
if (!window.matchMedia) (window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
