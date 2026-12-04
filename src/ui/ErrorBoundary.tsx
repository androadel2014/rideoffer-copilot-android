import React from 'react';
import { Text, View } from 'react-native';
import { Btn, color, font, Glyph, GlyphTile, space } from './ds';

interface State {
  error: Error | null;
}

/** Last line of defense: a render error shows a recoverable screen instead of closing the app. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <View style={{ flex: 1, backgroundColor: color.canvas, padding: space.xl, justifyContent: 'center' }}>
        <GlyphTile size={64} tint="rgba(255,159,10,0.14)">
          <Glyph.Alert size={24} />
        </GlyphTile>
        <Text style={[font.title, { marginTop: space.xl }]}>Something went wrong</Text>
        <Text style={[font.body, { marginTop: space.sm }]}>
          This screen hit an unexpected problem. Your history is safe. If you were watching, screen capture keeps running
          until you stop it from the notification.
        </Text>
        <Btn label="Try again" size="lg" onPress={() => this.setState({ error: null })} style={{ marginTop: space.x3 }} />
      </View>
    );
  }
}
