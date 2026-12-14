import snapsReducer, {
  addManySnaps,
  addSnap,
  clearAllSnaps,
  deleteSnap,
  normalizeTags,
  setSnapOcrText,
  toggleSnapFavorite,
  updateSnap,
} from '../src/features/snaps/store/snapsSlice';
import {
  collectPopularTags,
  filterSnaps,
  formatTagInput,
  parseIncomingDeepLinkUris,
  parseTagInput,
} from '../src/features/snaps/utils/snapUtils';

describe('snapsSlice', () => {
  it('adds single & batch snaps, normalizes tags, attaches OCR text, favorites, and deletes', () => {
    let state = snapsReducer(
      undefined,
      addSnap({
        id: 's1',
        title: '  GPay Rent Receipt  ',
        collection: 'payments',
        imageUri: 'file:///snaps/gpay.jpg',
        caption: '  December rent  ',
        tags: ['#Rent', 'UPI', 'rent'],
      }),
    );

    expect(state.items).toHaveLength(1);
    expect(state.items[0].title).toBe('GPay Rent Receipt');
    expect(state.items[0].tags).toEqual(['rent', 'upi']);

    state = snapsReducer(
      state,
      setSnapOcrText({ id: 's1', ocrText: 'UTR 434812900112 Paid to Ramesh' }),
    );
    expect(state.items[0].ocrText).toContain('434812900112');

    state = snapsReducer(state, toggleSnapFavorite('s1'));
    expect(state.items[0].isFavorite).toBe(true);

    state = snapsReducer(
      state,
      updateSnap({
        id: 's1',
        title: 'GPay Dec Rent',
        collection: 'payments',
        imageUri: 'file:///snaps/gpay.jpg',
        tags: ['rent', 'home'],
      }),
    );
    expect(state.items[0].tags).toEqual(['rent', 'home']);

    state = snapsReducer(
      state,
      addManySnaps([
        { title: 'Flight 1', collection: 'tickets', imageUri: 'file:///a.jpg', tags: ['goa'] },
        { title: 'Flight 2', collection: 'tickets', imageUri: 'file:///b.jpg', tags: ['goa'] },
      ]),
    );
    expect(state.items).toHaveLength(3);

    state = snapsReducer(state, deleteSnap('s1'));
    expect(state.items).toHaveLength(2);

    state = snapsReducer(state, clearAllSnaps());
    expect(state.items).toHaveLength(0);
  });
});

describe('snapUtils', () => {
  it('parses, formats, normalizes, and ranks popular tags', () => {
    expect(parseTagInput('#upi, #rent  december')).toEqual(['upi', 'rent', 'december']);
    expect(formatTagInput(['upi', 'rent'])).toBe('#upi #rent');
    expect(normalizeTags(['#Trip', 'trip', '  '])).toEqual(['trip']);

    const snaps = [
      {
        id: '1',
        title: 'GPay Proof',
        collection: 'payments' as const,
        imageUri: 'file:///1.jpg',
        tags: ['upi', 'rent'],
        ocrText: 'UTR 99887766',
        isFavorite: true,
        createdAt: '2026-12-13T08:00:00.000Z',
        updatedAt: '2026-12-13T08:00:00.000Z',
      },
      {
        id: '2',
        title: 'Wifi Password',
        collection: 'info' as const,
        imageUri: 'file:///2.jpg',
        tags: ['wifi', 'rent'],
        ocrText: 'SSID: HomeFiber5G',
        isFavorite: false,
        createdAt: '2026-12-12T08:00:00.000Z',
        updatedAt: '2026-12-12T08:00:00.000Z',
      },
    ];

    expect(collectPopularTags(snaps, 3)[0]).toBe('rent');
    expect(filterSnaps(snaps, '99887766', 'all', false)).toHaveLength(1);
    expect(filterSnaps(snaps, 'HomeFiber5G', 'info', false)).toHaveLength(1);
    expect(filterSnaps(snaps, '', 'all', false, 'wifi')).toHaveLength(1);
    expect(filterSnaps(snaps, '', 'all', true)).toHaveLength(1);

    expect(
      parseIncomingDeepLinkUris(encodeURIComponent('file:///data/snap-vault/capture_1.png')),
    ).toEqual(['file:///data/snap-vault/capture_1.png']);

    expect(
      parseIncomingDeepLinkUris(
        undefined,
        encodeURIComponent('file:///a.jpg,file:///b.jpg,file:///a.jpg'),
      ),
    ).toEqual(['file:///a.jpg', 'file:///b.jpg']);
  });
});
