import placesReducer, {
  addPlace,
  clearAllPlaces,
  deletePlace,
  hydratePlaces,
  importPlaces,
  recordVisit,
  toggleFavorite,
  updatePlace,
} from '../src/features/places/store/placesSlice';

describe('placesSlice', () => {
  it('adds a new place with trimmed fields, photoUri, and visitCount = 0', () => {
    const state = placesReducer(
      undefined,
      addPlace({
        id: 'p1',
        name: "  Ramesh's House  ",
        category: 'friends',
        person: '  Ramesh  ',
        address: '  12 Gandhi Street, Chennai  ',
        notes: '  Blue gate  ',
        photoUri: 'file:///photos/gate.jpg',
        latitude: 13.08268,
        longitude: 80.270718,
        accuracyMeters: 8,
      }),
    );

    expect(state.items).toHaveLength(1);
    expect(state.items[0]).toMatchObject({
      id: 'p1',
      name: "Ramesh's House",
      category: 'friends',
      person: 'Ramesh',
      address: '12 Gandhi Street, Chennai',
      notes: 'Blue gate',
      photoUri: 'file:///photos/gate.jpg',
      latitude: 13.08268,
      longitude: 80.270718,
      accuracyMeters: 8,
      isFavorite: false,
      visitCount: 0,
    });
  });

  it('updates an existing place and records navigation visits', () => {
    let state = placesReducer(
      undefined,
      addPlace({
        id: 'p1',
        name: 'Old Name',
        category: 'other',
        address: 'Old Address',
        latitude: 12.971599,
        longitude: 77.594566,
      }),
    );

    state = placesReducer(
      state,
      updatePlace({
        id: 'p1',
        name: 'New Name',
        category: 'work',
        person: 'Karthik',
        address: 'New Address',
        notes: '3rd floor',
        latitude: 12.971599,
        longitude: 77.594566,
      }),
    );

    state = placesReducer(state, recordVisit('p1'));
    state = placesReducer(state, recordVisit('p1'));

    expect(state.items[0].name).toBe('New Name');
    expect(state.items[0].visitCount).toBe(2);
    expect(state.items[0].lastVisitedAt).toBeDefined();
  });

  it('toggles favorite, imports newer records without losing local ones, and deletes', () => {
    let state = placesReducer(
      undefined,
      hydratePlaces({
        engine: 'sqlite',
        items: [
          {
            id: 'p1',
            name: 'Clinic',
            category: 'errands',
            address: 'Main Road',
            latitude: 13.0,
            longitude: 80.2,
            isFavorite: false,
            visitCount: 1,
            createdAt: '2026-12-10T00:00:00.000Z',
            updatedAt: '2026-12-10T00:00:00.000Z',
          },
        ],
      }),
    );

    expect(state.hydrated).toBe(true);
    expect(state.storageEngine).toBe('sqlite');

    state = placesReducer(state, toggleFavorite('p1'));
    expect(state.items[0].isFavorite).toBe(true);

    state = placesReducer(
      state,
      importPlaces([
        {
          id: 'p2',
          name: 'Beach Parking',
          category: 'parking',
          address: 'Marina',
          latitude: 13.05,
          longitude: 80.28,
          isFavorite: false,
          visitCount: 0,
          createdAt: '2026-12-13T00:00:00.000Z',
          updatedAt: '2026-12-13T00:00:00.000Z',
        },
      ]),
    );
    expect(state.items).toHaveLength(2);

    state = placesReducer(state, deletePlace('p1'));
    expect(state.items).toHaveLength(1);

    state = placesReducer(state, clearAllPlaces());
    expect(state.items).toHaveLength(0);
  });
});
