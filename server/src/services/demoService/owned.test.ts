import mongoose from 'mongoose';
import { demoOwnedModels } from '.';
import '../../models/userModel';

// The demo purge must remove every record a demo account can own. This fails when a new model
// that stores a user's data is added without being listed in demoService.
it('purges every model that stores data for a user', () => {
  const listed = new Map(demoOwnedModels().map(([name, field]) => [name, field]));
  const owning = mongoose
    .modelNames()
    .filter((name) => name !== 'User')
    .flatMap((name) => {
      const schema = mongoose.model(name).schema;
      return (['owner', 'user'] as const)
        .filter((field) => schema.path(field) !== undefined)
        .map((field) => [name, field] as const);
    });
  expect(owning.length).toBeGreaterThanOrEqual(15);
  for (const [name, field] of owning) expect([name, listed.get(name)]).toEqual([name, field]);
});
