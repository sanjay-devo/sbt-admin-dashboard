/* Minimal stand-ins for firebase/app, auth, functions, storage used by the perf harness. */
/* eslint-disable @typescript-eslint/no-explicit-any */
export const initializeApp = () => ({});
export const getAuth = () => ({ currentUser: { uid: 'admin0' } });
export const browserLocalPersistence = {};
export const setPersistence = async () => undefined;
export const connectAuthEmulator = () => undefined;
export const onIdTokenChanged = () => () => undefined;
export const signInWithEmailAndPassword = async () => ({});
export const signOut = async () => undefined;
export const sendPasswordResetEmail = async () => undefined;
export const updateProfile = async () => undefined;
export const updatePassword = async () => undefined;
export const reauthenticateWithCredential = async () => undefined;
export const EmailAuthProvider = { credential: () => ({}) };
export const createUserWithEmailAndPassword = async () => ({});
export const deleteUser = async () => undefined;
export const getFunctions = () => ({});
export const connectFunctionsEmulator = () => undefined;
export const httpsCallable = () => async () => ({ data: {} });
export class FunctionsError extends Error { code = ''; }
export const getStorage = () => ({});
export const connectStorageEmulator = () => undefined;
export const ref = () => ({});
export const uploadBytes = async () => undefined;
export const getDownloadURL = async () => '';
