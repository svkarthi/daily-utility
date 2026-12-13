import placesReducer, {
  addPlace,
  clearAllPlaces,
  deletePlace,
  toggleFavorite,
  updatePlace,
} from '../src/features/places/store/placesSlice';

describe('placesSlice', () => {
  it('adds a new place with trimmed fields at the top of the list', () => {
    const state = placesReducer(
      undefined,
      addPlace({
        id: 'p1',
        name: "  Ramesh's House  ",
        category: 'friends',
        person: '  Ramesh  ',
        address: '  12 Gandhi Street, Chennai  ',
        notes: '  Blue gate  ',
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
      latitude: 13.08268,
      longitude: 80.270718,
      accuracyMeters: 8,
      isFavorite: false,
    });
  });

  it('updates an existing place', () => {
    const initial = placesReducer(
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

    const updated = placesReducer(
      initial,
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

    expect(updated.items[0].name).toBe('New Name');
    expect(updated.items[0].category).toBe('work');
    expect(updated.items[0].person).toBe('Karthik');
    expect(updated.items[0].notes).toBe('3rd floor');
  });

  it('toggles favorite and deletes a place', () => {
    let state = placesReducer(
      undefined,
      addPlace({
        id: 'p1',
        name: 'Clinic',
        category: 'errands',
        address: 'Main Road',
        latitude: 13.0,
        longitude: 80.2,
      }),
    );

    state = placesReducer(state, toggleFavorite('p1'));
    expect(state.items[0].isFavorite).toBe(true);

    state = placesReducer(state, toggleFavorite('p1'));
    expect(state.items[0].isFavorite).toBe(false);

    state = placesReducer(state, deletePlace('p1'));
    expect(state.items).toHaveLength(0);
  });

  it('clears all saved places', () => {
    let state = placesReducer(
      undefined,
      addPlace({
        id: 'p1',
        name: 'A',
        category: 'food',
        address: 'Addr A',
        latitude: 13.0,
        longitude: 80.2,
      }),
    );
    state = placesReducer(
      state,
      addPlace({
        id: 'p2',
        name: 'B',
        category: 'parking',
        address: 'Addr B',
        latitude: 13.1,
        longitude: 80.3,
      }),
    );

    expect(state.items).toHaveLength(2);
    state = placesReducer(state, clearAllPlaces());
    expect(state.items).toHaveLength(0);
  });
});
