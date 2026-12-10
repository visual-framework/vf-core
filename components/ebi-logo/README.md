# EMBL-EBI Logo component

## About

Provides the EMBL-EBI logo and the ELIXIR logo assets used by the Visual Framework.

## Usage

Use `ebi-logo` for the black logo or `ebi-logo--white` for the white logo.
Assets default to the VF production CDN (v2.5.31). Set the Sass variable
`$ebi-logo-assets-path` before import to use a different published asset
directory, such as a local copy (relative paths are relative to the stylesheet).

## Install

```shell
yarn add --dev @visual-framework/ebi-logo
```

```scss
@import "@visual-framework/ebi-logo/index.scss";
```
