//! Puts the icon and version into the program file.
fn main() -> std::io::Result<()> {
    println!("cargo:rerun-if-changed=src/icon.ico");
    winresource::WindowsResource::new().set_icon("src/icon.ico").compile()
}
