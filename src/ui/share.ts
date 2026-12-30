import {Alert} from 'react-native';
import Share from 'react-native-share';
import {translate} from '../i18n';

/** UTF-8 a base64, sin depender de Buffer. */
function toBase64(text: string): string {
  const bytes = encodeURIComponent(text).replace(/%([0-9A-F]{2})/g, (_, h) =>
    String.fromCharCode(parseInt(h, 16)),
  );
  return btoa(bytes);
}

/**
 * Todo sale como texto plano: es lo que más apps aceptan, y la extensión la da el nombre.
 * En Android la librería agregaba otra extensión (`motor.eng.txt`); ver patches/.
 */
export async function shareFile(name: string, text: string): Promise<void> {
  try {
    await Share.open({
      url: `data:text/plain;base64,${toBase64(text)}`,
      filename: name,
      type: 'text/plain',
      // Android: la librería solo tiene permiso para compartir desde la caché interna.
      useInternalStorage: true,
      failOnCancel: false,
    });
  } catch {
    // Cancelar no llega acá (failOnCancel): esto es un error de verdad.
    Alert.alert(translate('shareFail'));
  }
}
