// Test data: the Meddy rig (meddy.model.json, the model.json of a real model, made with this app). Only the rig
// description is kept here: the artwork belongs to its artist and stays out of the repository.
import { readFileSync } from 'node:fs';

/** A fresh copy of Meddy's model.json, parsed but not validated. */
export const meddy = (): any => JSON.parse(readFileSync(new URL('./meddy.model.json', import.meta.url), 'utf8'));
