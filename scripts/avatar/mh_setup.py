"""mh_setup.py — install the MPFB2 (MakeHuman for Blender) extension into Blender-as-a-module, once.

    python scripts/avatar/mh_setup.py <path-to-mpfb-extension.zip> [<path-to-makehuman_system_assets.zip>]

Get the extension zip from extensions.blender.org (MPFB) and, if wanted, the CC0 system assets from the MakeHuman
community downloads. Both are tools that run here; nothing of MPFB's GPL code is shipped in Plajah.
"""
import os
import sys

import bpy
import addon_utils


def installed():
    return [m.__name__ for m in addon_utils.modules() if m.__name__.split('.')[-1] == 'mpfb']


def main():
    args = [a for a in sys.argv[1:] if a.lower().endswith('.zip')]
    if not args:
        sys.exit(__doc__)
    ext = os.path.abspath(args[0])
    if not installed():
        bpy.ops.extensions.package_install_files(filepath=ext, repo='user_default', enable_on_install=True)
        bpy.ops.wm.save_userpref()
    names = installed()
    if not names:
        sys.exit('MPFB did not install')
    addon_utils.enable(names[0], default_set=True)
    print('MPFB installed as', names[0])
    if len(args) > 1:
        # The system assets (skins, eyes, eyebrows, hair, clothes) go into MPFB's user data folder.
        bpy.ops.mpfb.load_library(filepath=os.path.abspath(args[1]))
        print('system assets loaded')


if __name__ == '__main__':
    main()
