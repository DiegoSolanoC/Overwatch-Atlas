import fs from 'node:fs';
import vm from 'node:vm';

const files = [
    'src/features/gallery/gallery-mode/heroSignatureRender.js',
    'src/features/gallery/gallery-mode/heroSignatureEditor.js',
    'src/features/gallery/gallery-mode/heroBiographySelection.js',
    'src/features/gallery/gallery-mode/GalleryModeMount.js',
    'src/features/universal-features/atlas-mode-runtime/ModeOrchestrator.js',
    'src/features/universal-features/atlas-boot/LoadingOrchestrator.js',
];

for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    new vm.SourceTextModule(source, { identifier: file });
    console.log(`parsed ${file}`);
}
