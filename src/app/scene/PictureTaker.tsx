import { useThree } from '@react-three/fiber';
import { useEffect, type RefObject } from 'react';
import { MathUtils, PerspectiveCamera } from 'three';
import type { CityModel } from '../state/cityModel.ts';
import { usePicture, type PictureSize } from '../state/picture.ts';
import { frameOutline, outlineOf } from './framing.ts';

const NO_EDGES = { left: 0, right: 0, top: 0, bottom: 0 };

/** Draws one frame at another size. It happens within a single task, so nothing flickers on screen. */
export function PictureTaker({ city, isHome }: { city: CityModel; isHome: RefObject<boolean> }) {
  const get = useThree((state) => state.get);

  useEffect(() => {
    const take = (size: PictureSize): HTMLCanvasElement => {
      const { gl, scene, camera: screenCamera, size: screen, invalidate } = get();
      const camera = (screenCamera as PerspectiveCamera).clone();
      const screenAspect = camera.aspect;
      camera.clearViewOffset();
      camera.aspect = size.width / size.height;
      if (isHome.current) {
        const { target, offset } = frameOutline(outlineOf(city), camera.fov, size, NO_EDGES);
        camera.position.copy(target).add(offset);
        camera.lookAt(target);
      } else if (screenAspect > camera.aspect) {
        // Keeps both sides of the view when the picture is narrower than the screen.
        camera.fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(camera.fov / 2)) * (screenAspect / camera.aspect)));
      }
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();

      const picture = document.createElement('canvas');
      picture.width = size.width;
      picture.height = size.height;
      const pixelRatio = gl.getPixelRatio();
      try {
        gl.setPixelRatio(1);
        gl.setSize(size.width, size.height, false);
        gl.render(scene, camera);
        // Read straight away: the drawing buffer is cleared once this task ends.
        picture.getContext('2d')?.drawImage(gl.domElement, 0, 0);
      } finally {
        gl.setPixelRatio(pixelRatio);
        gl.setSize(screen.width, screen.height, false);
        gl.render(scene, screenCamera);
        invalidate();
      }
      return picture;
    };
    usePicture.setState({ take });
    return () => usePicture.setState({ take: null });
  }, [city, get, isHome]);

  return null;
}
