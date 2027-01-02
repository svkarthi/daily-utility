import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { PanResponder, Text } from 'react-native';

import { BottomSheetModal } from '../src/core/components/BottomSheetModal';
import BeforeAfterCompare from '../src/features/scanner/components/BeforeAfterCompare';
import PageMarkupModal from '../src/features/scanner/components/PageMarkupModal';
import PagePreviewImage from '../src/features/scanner/components/PagePreviewImage';
import RestoreAndExpandModal from '../src/features/scanner/components/RestoreAndExpandModal';
import SplitSpreadModal from '../src/features/scanner/components/SplitSpreadModal';
import ToneLabModal from '../src/features/scanner/components/ToneLabModal';
import { DEFAULT_TONE_RECIPE, type PageAnnotation, type ScannedPage } from '../src/features/scanner/types';

const mockToast = jest.fn();

jest.mock('@core/components/ToastProvider', () => ({
  useToast: () => ({ showToast: mockToast }),
}));
jest.mock('@core/theme', () => ({
  useTheme: () => ({
    colors: {
      bg: '#fff',
      card: '#fff',
      surface: '#f5f5f5',
      border: '#ddd',
      text: '#111',
      muted: '#666',
      primary: '#6d28d9',
      primaryDark: '#4c1d95',
      primaryBg: '#ede9fe',
      danger: '#dc2626',
      inputBg: '#f9fafb',
    },
    isDark: false,
  }),
  spacing: { xs: 4, sm: 8, md: 16, lg: 24 },
  radius: { sm: 6, md: 10, lg: 16, xl: 20, pill: 30 },
}));
jest.mock('@core/components/ui', () => {
  const React = require('react');
  const { Pressable, Text, View } = require('react-native');
  return {
    AppText: ({ children }: { children: React.ReactNode }) => React.createElement(Text, null, children),
    AppButton: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
      React.createElement(
        Pressable,
        { accessibilityRole: 'button', disabled, onPress: disabled ? undefined : onPress },
        React.createElement(Text, null, label),
      ),
    Chip: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      React.createElement(Pressable, { accessibilityRole: 'button', onPress }, React.createElement(Text, null, label)),
    Card: ({ children }: { children: React.ReactNode }) => React.createElement(View, null, children),
    useBottomInset: () => 0,
  };
});
jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: ({ name }: { name: string }) =>
    require('react').createElement(require('react-native').Text, null, name),
}));
jest.mock('react-native-svg', () => {
  const React = require('react');
  const { View } = require('react-native');
  const mockEl = (name: string) => (props: Record<string, unknown>) =>
    React.createElement(View, { testID: `svg-${name}`, ...props });
  return {
    __esModule: true,
    default: mockEl('Svg'),
    Svg: mockEl('Svg'),
    Path: mockEl('Path'),
    Rect: mockEl('Rect'),
    Ellipse: mockEl('Ellipse'),
    Line: mockEl('Line'),
    SvgXml: mockEl('SvgXml'),
  };
});
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('../src/features/scanner/components/SignaturePadModal', () => ({
  __esModule: true,
  default: ({
    visible,
    onSaveSignature,
  }: {
    visible: boolean;
    onSaveSignature: (svg: string) => void;
  }) =>
    visible
      ? require('react').createElement(
          require('react-native').Pressable,
          { onPress: () => onSaveSignature('<svg viewBox="0 0 100 50"><path d="M 0 0 L 50 50"/></svg>') },
          require('react').createElement(require('react-native').Text, null, 'Save Mock Sig'),
        )
      : null,
}));
jest.mock('../src/features/scanner/components/InkStampExtractorModal', () => ({
  __esModule: true,
  default: ({
    visible,
    onSaveStamp,
  }: {
    visible: boolean;
    onSaveStamp: (uri: string) => void;
  }) =>
    visible
      ? require('react').createElement(
          require('react-native').Pressable,
          { onPress: () => onSaveStamp('file:///signatures/new_stamp.png') },
          require('react').createElement(require('react-native').Text, null, 'Save Mock InkStamp'),
        )
      : null,
}));
jest.mock('../src/features/scanner/services/imageTransformService', () => ({
  computeHistogram: jest.fn(async () => ({ bins: new Array(64).fill(0.5), clipLowPct: 1, clipHighPct: 2 })),
  applyToneRecipe: jest.fn(async () => ({ status: 'applied', uri: 'file:///scanned-docs/toned.jpg' })),
  restoreDocumentImage: jest.fn(async () => ({ status: 'applied', uri: 'file:///scanned-docs/restored.jpg' })),
  expandCanvasImage: jest.fn(async () => ({ status: 'applied', uri: 'file:///scanned-docs/expanded.jpg' })),
  splitSpreadImage: jest.fn(async () => ({ firstUri: 'file:///a.jpg', secondUri: 'file:///b.jpg' })),
  isNativeToneLabAvailable: () => true,
  isNativeRestoreAvailable: () => true,
  isNativeCanvasExpandAvailable: () => true,
  isNativeSplitSpreadAvailable: () => true,
}));
jest.mock('../src/features/scanner/services/pageRenderService', () => ({
  renderPageForExport: jest.fn(async (p: ScannedPage) => ({ uri: p.uri, burnedIn: true })),
}));

type CapturedResponder = Parameters<typeof PanResponder.create>[0];

function spyPanResponders() {
  const captured: CapturedResponder[] = [];
  const origCreate = PanResponder.create;
  const spy = jest.spyOn(PanResponder, 'create').mockImplementation((cfg) => {
    captured.push(cfg);
    return origCreate.call(PanResponder, cfg);
  });
  return { captured, restore: () => spy.mockRestore() };
}

const samplePage: ScannedPage = {
  id: 'p-studio',
  uri: 'file:///scanned-docs/studio.jpg',
  rotation: 0,
  filter: 'original',
  annotationSpace: 'image',
  annotations: [
    { id: 'init-r', type: 'redact', x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
    {
      id: 'init-p',
      type: 'path',
      x: 0.5,
      y: 0.5,
      width: 0.2,
      height: 0.2,
      points: [[0.5, 0.5], [0.7, 0.7]],
      color: '#1D4ED8',
      strokeWidth: 0.007,
    },
  ],
  addedAt: '2027-01-02T00:00:00.000Z',
};

describe('PageMarkupModal — full interactive tools, gestures, select inspector, zoom & undo/redo', () => {
  it('draws boxes, pen strokes, shapes, text, signatures, ink stamps, transforms selected items, and zooms', async () => {
    const pan = spyPanResponders();
    const onApply = jest.fn();
    const onSaveSig = jest.fn();
    const onSaveStamp = jest.fn();
    const onClose = jest.fn();

    try {
      await render(
        <PageMarkupModal
          visible
          page={samplePage}
          savedSignatureSvg={null}
          savedInkStampUri={null}
          onSaveSignatureTemplate={onSaveSig}
          onSaveInkStampUri={onSaveStamp}
          onApplyAnnotations={onApply}
          onClose={onClose}
        />,
      );

      const responder = pan.captured[pan.captured.length - 1];
      const evt = (x: number, y: number, touches?: { locationX: number; locationY: number }[]) =>
        ({ nativeEvent: { locationX: x, locationY: y, touches: touches ?? [{ locationX: x, locationY: y }] } } as never);
      const gs = {} as never;

      await fireEvent.press(screen.getByLabelText('Zoom in markup canvas'));
      await fireEvent.press(screen.getByLabelText('Zoom out markup canvas'));
      await fireEvent.press(screen.getByLabelText('Reset markup zoom'));

      await act(async () => {
        responder.onPanResponderGrant?.(
          evt(100, 100, [
            { locationX: 80, locationY: 100 },
            { locationX: 160, locationY: 100 },
          ]),
          gs,
        );
        responder.onPanResponderMove?.(
          evt(100, 100, [
            { locationX: 60, locationY: 100 },
            { locationX: 200, locationY: 100 },
          ]),
          gs,
        );
        responder.onPanResponderRelease?.(evt(100, 100, []), gs);
      });
      await fireEvent.press(screen.getByLabelText('Reset markup zoom'));

      for (const label of ['Redact', 'Whiteout', 'Magic Eraser', 'Highlight']) {
        await fireEvent.press(screen.getByText(label));
        await act(async () => {
          responder.onPanResponderGrant?.(evt(30, 40), gs);
          responder.onPanResponderMove?.(evt(120, 90), gs);
          responder.onPanResponderRelease?.(evt(120, 90), gs);
        });
      }

      await fireEvent.press(screen.getByText('Pen'));
      await act(async () => {
        responder.onPanResponderGrant?.(evt(40, 40), gs);
        responder.onPanResponderMove?.(evt(80, 90), gs);
        responder.onPanResponderMove?.(evt(130, 120), gs);
        responder.onPanResponderRelease?.(evt(130, 120), gs);
        responder.onPanResponderGrant?.(evt(200, 200), gs);
        responder.onPanResponderRelease?.(evt(200, 200), gs);
      });

      await fireEvent.press(screen.getByText('Shapes'));
      for (const shapeLabel of ['Rect', 'Circle', 'Line', 'Arrow']) {
        await fireEvent.press(screen.getByText(shapeLabel));
        await act(async () => {
          responder.onPanResponderGrant?.(evt(50, 50), gs);
          responder.onPanResponderMove?.(evt(140, 140), gs);
          responder.onPanResponderRelease?.(evt(140, 140), gs);
        });
      }

      await fireEvent.press(screen.getByText('Text'));
      await fireEvent.changeText(screen.getByPlaceholderText(/Label text to stamp/i), 'VERIFIED');
      await act(async () => {
        responder.onPanResponderGrant?.(evt(150, 180), gs);
        responder.onPanResponderRelease?.(evt(150, 180), gs);
      });

      await fireEvent.press(screen.getByText('Sign'));
      await act(async () => {
        responder.onPanResponderGrant?.(evt(120, 220), gs);
        responder.onPanResponderRelease?.(evt(120, 220), gs);
      });
      await fireEvent.press(screen.getByText('Save Mock Sig'));
      expect(onSaveSig).toHaveBeenCalled();

      await fireEvent.press(screen.getByText('Ink Stamp'));
      await act(async () => {
        responder.onPanResponderGrant?.(evt(120, 240), gs);
        responder.onPanResponderRelease?.(evt(120, 240), gs);
      });
      await fireEvent.press(screen.getByText('Save Mock InkStamp'));
      expect(onSaveStamp).toHaveBeenCalled();

      await fireEvent.press(screen.getByText('Select'));
      await act(async () => {
        responder.onPanResponderGrant?.(evt(45, 54), gs);
        responder.onPanResponderMove?.(evt(75, 74), gs);
        responder.onPanResponderRelease?.(evt(75, 74), gs);
      });

      await fireEvent.press(screen.getByText('+ Size'));
      await fireEvent.press(screen.getByText('− Size'));
      await fireEvent.press(screen.getByText('Front'));
      await fireEvent.press(screen.getByText('Back'));
      await fireEvent.press(screen.getByText('Copy'));
      await fireEvent.press(screen.getByText('Delete'));

      await act(async () => {
        responder.onPanResponderGrant?.(evt(180, 216), gs);
        responder.onPanResponderMove?.(evt(195, 226), gs);
        responder.onPanResponderRelease?.(evt(195, 226), gs);
      });
      await fireEvent.press(screen.getByText('Copy'));
      await act(async () => {
        responder.onPanResponderTerminate?.(evt(0, 0), gs);
      });

      await fireEvent.press(screen.getByText('Undo'));
      await fireEvent.press(screen.getByText('Redo'));
      await fireEvent.press(screen.getByText('Clear'));
      await fireEvent.press(screen.getByText('Undo'));
      await fireEvent.press(screen.getByText(/^Apply \(/));
      expect(onApply).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    } finally {
      pan.restore();
    }
  });
});

describe('ToneLabModal, RestoreAndExpandModal, SplitSpreadModal, BeforeAfterCompare, PagePreviewImage & BottomSheetModal', () => {
  it('exercises ToneLabModal controls, curves, presets save/apply/delete, and compare slider', async () => {
    const onSavePreset = jest.fn();
    const onDeletePreset = jest.fn();
    const onApplyUri = jest.fn();

    await render(
      <ToneLabModal
        visible
        page={samplePage}
        savedPresets={[
          { id: 'pr-1', name: 'Contract', filter: 'document', toneRecipe: { ...DEFAULT_TONE_RECIPE, sharpen: 0.5 } },
        ]}
        onSavePreset={onSavePreset}
        onDeletePreset={onDeletePreset}
        onApplyUri={onApplyUri}
        onClose={jest.fn()}
      />,
    );

    await fireEvent.press(screen.getByText('Contract'));
    await fireEvent.press(screen.getByText('S-Curve'));
    await fireEvent.press(screen.getByText('Lift Shadows'));
    await fireEvent.press(screen.getByText('Crisp Ink'));
    await fireEvent.press(screen.getByText('Auto Enhance'));
    await fireEvent.press(screen.getByText('Compare'));
    await fireEvent.press(screen.getByText('Auto White Balance'));
    await fireEvent.press(screen.getByText('Reset'));
    await fireEvent.press(screen.getByLabelText('Increase Black Point'));
    await fireEvent.press(screen.getByLabelText('Decrease Black Point'));
    await fireEvent.press(screen.getByLabelText('Decrease White Point'));
    await fireEvent.press(screen.getByLabelText('Increase White Point'));
    await fireEvent.press(screen.getByLabelText('Increase Midtone Gamma'));
    await fireEvent.press(screen.getByLabelText('Decrease Midtone Gamma'));
    await fireEvent.press(screen.getByLabelText('Increase Temperature'));
    await fireEvent.press(screen.getByLabelText('Decrease Temperature'));
    await fireEvent.press(screen.getByLabelText('Increase Tint'));
    await fireEvent.press(screen.getByLabelText('Decrease Tint'));
    await fireEvent.press(screen.getByLabelText('Increase Saturation'));
    await fireEvent.press(screen.getByLabelText('Decrease Saturation'));
    await fireEvent.press(screen.getByLabelText('Increase Sharpen'));
    await fireEvent.press(screen.getByLabelText('Decrease Sharpen'));
    await fireEvent.press(screen.getByLabelText('Increase De-Shadow'));
    await fireEvent.press(screen.getByLabelText('Decrease De-Shadow'));
    await fireEvent.press(screen.getByText('Save Preset'));
    await fireEvent.changeText(screen.getByPlaceholderText(/Preset name/i), 'Receipts');
    await fireEvent.press(screen.getByText('Save'));
    expect(onSavePreset).toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText('Delete preset Contract'));
    expect(onDeletePreset).toHaveBeenCalledWith('pr-1');
  });

  it('exercises BeforeAfterCompare drag, SplitSpreadModal drag, RestoreAndExpandModal steppers, PagePreviewImage & BottomSheetModal', async () => {
    const pan = spyPanResponders();
    try {
      await render(
        <BeforeAfterCompare
          before={<Text>Orig</Text>}
          after={<Text>Edited</Text>}
          height={200}
        />,
      );
      const cmp = pan.captured[pan.captured.length - 1];
      await act(async () => {
        cmp.onPanResponderGrant?.({ nativeEvent: { locationX: 120 } } as never, {} as never);
        cmp.onPanResponderMove?.({ nativeEvent: { locationX: 210 } } as never, {} as never);
      });

      await render(
        <SplitSpreadModal
          visible
          page={samplePage}
          onApplySplit={jest.fn()}
          onClose={jest.fn()}
        />,
      );
      const splitPan = pan.captured[pan.captured.length - 1];
      await act(async () => {
        splitPan.onPanResponderGrant?.({ nativeEvent: { locationX: 140, locationY: 100 } } as never, {} as never);
        splitPan.onPanResponderMove?.({ nativeEvent: { locationX: 160, locationY: 110 } } as never, {} as never);
      });
    } finally {
      pan.restore();
    }

    await render(
      <RestoreAndExpandModal
        visible
        page={samplePage}
        initialMode="restore"
        onApplyUri={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    await fireEvent.press(screen.getByText('Bleed-Through'));
    await fireEvent.press(screen.getByText('Despeckle'));
    await fireEvent.press(screen.getByText('Warm Paper'));
    await fireEvent.press(screen.getByLabelText('Decrease restore strength'));
    await fireEvent.press(screen.getByLabelText('Increase restore strength'));
    await fireEvent.press(screen.getByText('Expand Canvas'));
    await fireEvent.press(screen.getByText('Letter'));
    await fireEvent.press(screen.getByText('Square'));
    await fireEvent.press(screen.getByText('A4'));
    await fireEvent.press(screen.getByLabelText('Shrink content on expanded page'));
    await fireEvent.press(screen.getByLabelText('Grow content on expanded page'));
    await fireEvent.press(screen.getByText('Left'));
    await fireEvent.press(screen.getByText('Right'));
    await fireEvent.press(screen.getByText('Top'));
    await fireEvent.press(screen.getByText('Bottom'));
    await fireEvent.press(screen.getByText('Center'));

    const allAnns: PageAnnotation[] = [
      { id: '1', type: 'redact', x: 0.1, y: 0.1, width: 0.2, height: 0.1 },
      { id: '2', type: 'whiteout', x: 0.3, y: 0.1, width: 0.2, height: 0.1 },
      { id: '3', type: 'heal', x: 0.5, y: 0.1, width: 0.2, height: 0.1 },
      { id: '4', type: 'highlight', x: 0.1, y: 0.25, width: 0.2, height: 0.1 },
      { id: '5', type: 'stamp', x: 0.3, y: 0.25, width: 0.2, height: 0.1, imageUri: 'file:///s.png', opacity: 0.8 },
      { id: '6', type: 'text', x: 0.5, y: 0.25, width: 0.2, height: 0.1, text: 'OK', color: '#111', bgColor: '#fff' },
      { id: '7', type: 'shape', shape: 'ellipse', x: 0.1, y: 0.4, width: 0.2, height: 0.1, color: '#111', strokeWidth: 0.007 },
      { id: '8', type: 'shape', shape: 'line', x: 0.3, y: 0.4, width: 0.2, height: 0.1, color: '#111', strokeWidth: 0.007, lineRotation: 270 },
      { id: '9', type: 'shape', shape: 'arrow', x: 0.5, y: 0.4, width: 0.2, height: 0.1, color: '#111', strokeWidth: 0.007, lineRotation: 90 },
      { id: '10', type: 'shape', shape: 'rect', x: 0.7, y: 0.4, width: 0.2, height: 0.1, color: '#111', strokeWidth: 0.007 },
      { id: '11', type: 'path', x: 0.1, y: 0.6, width: 0.2, height: 0.1, points: [[0.1, 0.6]], color: '#111', strokeWidth: 0.007 },
      { id: '12', type: 'signature', x: 0.4, y: 0.6, width: 0.2, height: 0.1, svgMarkup: '<svg viewBox="0 0 10 10"/>' },
    ];
    await render(
      <PagePreviewImage
        uri="file:///scanned-docs/p.jpg"
        filter="bw"
        rotation={90}
        annotations={allAnns}
        height={240}
        frameWidth={300}
      />,
    );

    const onCloseSheet = jest.fn();
    await render(
      <BottomSheetModal visible title="Real Sheet" subtitle="Sub" onClose={onCloseSheet}>
        <Text>Body</Text>
      </BottomSheetModal>,
    );
    expect(screen.getByText('Real Sheet')).toBeTruthy();
  });
});
