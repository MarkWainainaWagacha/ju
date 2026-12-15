# AttendEase — GitHub APK build

## Automatic Android APK build

The GitHub Actions workflow is located at:

`.github/workflows/deploy.yml`

GitHub Actions requires the folder name to start with a dot. The folder may be visually hidden in some file browsers, but do not rename it to `github` or the workflow will not run.

### Uploading this project

1. Extract the ZIP.
2. Open the extracted `hey-main` folder.
3. Upload/commit the **contents** of `hey-main` to the root of your GitHub repository. Do not upload `hey-main` as a nested folder.
4. Make sure the repository root contains both `package.json` and `.github/workflows/deploy.yml`.
5. On GitHub, open **Actions**. Enable Actions if GitHub asks.
6. Select **Build Android APK** and click **Run workflow**, or push a new commit to any branch.
7. When the run succeeds, open the run and download the `AttendEase-debug-apk` artifact.

The workflow creates a debug APK. It does not sign a Play Store release.
