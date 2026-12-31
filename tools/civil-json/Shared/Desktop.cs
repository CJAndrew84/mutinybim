// SPDX-License-Identifier: Apache-2.0
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Windows.Forms;

namespace Mutiny.CivilJson;

internal static class Desktop
{
    private const string Filter = "Civil JSON (*.json)|*.json";
    public static List<Axis>? Open()
    {
        using var file = new OpenFileDialog {
            Filter = Filter, RestoreDirectory = true, CheckFileExists = true,
            Title = "Import MutinyBIM alignments and design profiles"
        };
        if (file.ShowDialog() != DialogResult.OK) return null;
        var axes = Contract.ReadFile(file.FileName);
        if (!Review(axes, true)) return null;
        return axes;
    }

    public static bool Save(List<Axis> axes)
    {
        Contract.Prepare(axes);
        if (!Review(axes, false)) return false;
        using var file = new SaveFileDialog {
            Filter = Filter, DefaultExt = "json", FileName = "alignments.json", AddExtension = true,
            RestoreDirectory = true, OverwritePrompt = true, Title = "Export to MutinyBIM alignment JSON"
        };
        if (file.ShowDialog() != DialogResult.OK) return false;
        // Protect editable project snapshots from accidental replacement with an alignment array.
        if (File.Exists(file.FileName))
        {
            using var input = File.OpenText(file.FileName);
            int c;
            do { c = input.Read(); } while (c >= 0 && char.IsWhiteSpace((char)c));
            if (c != '[') throw new InvalidDataException("Choose a new file name. Only alignment arrays may be replaced.");
        }
        Contract.SaveFile(file.FileName, axes);
        return true;
    }

    private static bool Review(List<Axis> axes, bool import)
    {
        var grid = axes[0].CustomData;
        if (axes.Any(a => a.CustomData.CRS != grid.CRS || a.CustomData.VerticalDatum != grid.VerticalDatum ||
                          Math.Abs(a.CustomData.GridScale - grid.GridScale) > 1e-12))
            throw new InvalidDataException("Use one shared coordinate frame per exchange file.");

        using var form = new Form {
            Text = "MutinyBIM  /  Civil JSON", StartPosition = FormStartPosition.CenterScreen,
            ClientSize = new Size(686, 440), MinimizeBox = false, MaximizeBox = false, ShowInTaskbar = false,
            FormBorderStyle = FormBorderStyle.FixedDialog, AutoScaleMode = AutoScaleMode.Dpi,
            Font = new Font("Segoe UI", 9F)
        };
        void Label(string caption, int x, int y, int width, int height = 24) =>
            form.Controls.Add(new Label { Text = caption, Left = x, Top = y, Width = width, Height = height, UseMnemonic = false });
        TextBox Field(string value, int x, int width = 232)
        {
            var box = new TextBox { Text = value, Left = x, Top = 259, Width = width, MaxLength = 128, ReadOnly = import };
            form.Controls.Add(box);
            return box;
        }
        Label(import ? "Select the alignments to create" : "Check the alignments to export", 20, 16, 640);
        var list = new CheckedListBox {
            Left = 20, Top = 43, Width = 644, Height = 179, HorizontalScrollbar = true,
            CheckOnClick = true, IntegralHeight = false, Enabled = import
        };
        foreach (var road in axes)
            list.Items.Add($"{road.Name}     {road.StartStation:F3} – {road.EndStation:F3} m     {(road.Profiles.Count == 0 ? "Horizontal only" : string.Join(", ", road.Profiles.Select(p => p.Name)))}", true);
        form.Controls.Add(list);
        Label("Projected CRS", 20, 234, 230);
        Label("Vertical datum", 270, 234, 230);
        Label("Grid scale", 525, 234, 135);
        var crs = Field(grid.CRS, 20);
        var datum = Field(grid.VerticalDatum, 270);
        var scale = Field(grid.GridScale.ToString("R"), 525, 139);
        Label("Coordinates are already in grid metres. No transformation is applied. Blank fields mean unknown. Only alignments and their design profiles will transfer.", 20, 297, 644, 47);
        var confirmed = new CheckBox {
            Text = "I have checked the grid, units, scale and vertical datum against this model.",
            Top = 344, Left = 20, Width = 640, Height = 28
        };
        var ok = new Button { Text = import ? "Import" : "Save as…", Left = 540, Top = 388, Height = 32, Width = 124, Enabled = false };
        var cancel = new Button { Text = "Cancel", Top = 388, Left = 418, Width = 110, Height = 32, DialogResult = DialogResult.Cancel };
        form.Controls.AddRange(new Control[] { confirmed, ok, cancel });
        confirmed.CheckedChanged += (_, _) => ok.Enabled = confirmed.Checked;
        crs.TextChanged += (_, _) => confirmed.Checked = false;
        scale.TextChanged += (_, _) => confirmed.Checked = false;
        datum.TextChanged += (_, _) => confirmed.Checked = false;
        ok.Click += (_, _) =>
        {
            if (list.CheckedItems.Count == 0)
            {
                MessageBox.Show(form, "Select at least one alignment.", form.Text);
                return;
            }
            if (!double.TryParse(scale.Text, System.Globalization.NumberStyles.Float, null, out double factor)
                || !(factor > 0 && factor < 10))
            {
                MessageBox.Show(form, "Enter the positive grid scale of the shared frame.", form.Text);
                return;
            }
            form.DialogResult = DialogResult.OK;
        };
        form.CancelButton = cancel;
        if (form.ShowDialog() != DialogResult.OK) return false;
        if (import)
        {
            for (int i = axes.Count - 1; i >= 0; i--)
                if (!list.GetItemChecked(i)) axes.RemoveAt(i);
        }
        else foreach (var a in axes)
        {
            a.CustomData.GridScale = double.Parse(scale.Text, System.Globalization.NumberStyles.Float);
            a.CustomData.CRS = crs.Text.Trim();
            a.CustomData.VerticalDatum = datum.Text.Trim();
        }
        return true;
    }
}
