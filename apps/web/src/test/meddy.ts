// Test data: the Meddy rig (meddy.model.json, the model.json of a real model, made with this app). Only the rig
// description is kept here: the artwork belongs to its artist and stays out of the repository.
import { readFileSync } from 'node:fs';

/** Meddy's 2.0 rig (head turn, bends, liveliness) as 2.0 saves it: format version 4. Every later app must open it. */
export const meddy2 = (): any => JSON.parse(readFileSync(new URL('./meddy-2.0.model.json', import.meta.url), 'utf8'));

/** A fresh copy of Meddy's model.json, parsed but not validated. */
export const meddy = (): any => JSON.parse(readFileSync(new URL('./meddy.model.json', import.meta.url), 'utf8'));
